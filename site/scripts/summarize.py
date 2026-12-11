#!/usr/bin/env python3
"""Write the "What you will learn" summaries in site/data/summaries.json.

    node site/build.mjs                    # writes site/dist/resources.json
    AWS_REGION=us-east-1 python3 site/scripts/summarize.py [--dry-run] [--only ID]

Only resources without a current summary are sent to the model. A summary is
current when its stored hash matches the resource's hash in resources.json, which
build.mjs computes from the name, author, description and links, so editing a
README row is what triggers a new summary for that row and nothing else.

Rules for the model, enforced by validate() below rather than trusted:
  * use only the README row and the linked page's own title and description;
  * no numbers, versions or years that are not in that input;
  * no hype words, no em dash, at most 45 words.
A summary that fails validation is not stored; the page then shows the README
description alone, which is always correct.

Needs boto3 and Bedrock access to MODEL in us-east-1 (the same model and
facts-only approach as adm-spec-dashboard's ai-summaries.py).
"""
import argparse
import concurrent.futures as cf
import datetime as dt
import html
import json
import os
import re
import ssl
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.dirname(HERE)
RESOURCES = os.path.join(SITE, "dist", "resources.json")
STORE = os.path.join(SITE, "data", "summaries.json")
CARD_STORE = os.path.join(SITE, "data", "card-text.json")
CARD_MAX = 100
MODEL = os.environ.get("SUMMARY_MODEL", "qwen.qwen3-next-80b-a3b")

PROMPT = """You write one short "What you will learn" note for a RISC-V learning resource.

Use ONLY the facts in the JSON below. Do not add anything from your own knowledge:
no numbers, versions, prices, durations, languages or claims that are not in it.
Ignore page_description if it is boilerplate or unrelated to the resource.

Say what a learner will learn, practise or be able to do with it (for a tool, board
or core: what they can use it for while learning RISC-V). 1 or 2 sentences, at most
40 words, plain and neutral. Do not start with the resource's name or "This
resource"; start with a verb or the subject ("Walks through...", "Covers...").
No praise words. Never use an em dash.

Reply with the note only.

{facts}"""

SHORT_PROMPT = """Shorten this description of a RISC-V learning resource to at most 95 characters
for a small card. Keep only facts that are in it; drop details rather than invent or
generalise. Plain and neutral, no praise words, no em dash, no quotes around the answer.
Do not start with the resource's name; the card already shows it.
Reply with the shortened text only.

Name: {name}
Description: {desc}"""

HYPE = re.compile(
    r"\b(great|best|excellent|comprehensive|powerful|must[- ]have|perfect|ideal|amazing|"
    r"world[- ]class|cutting[- ]edge|essential|invaluable|unparalleled)\b",
    re.I,
)


def page_meta(url):
    """The linked page's own <title> and meta description, if it serves them."""
    if not url.startswith("http"):
        return {}
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 learn-riscv-summaries", "Accept-Language": "en"})
        body = urllib.request.urlopen(req, timeout=15, context=ssl.create_default_context()).read(400_000).decode("utf8", "ignore")
    except Exception:
        return {}

    def grab(pattern):
        m = re.search(pattern, body, re.I | re.S)
        return html.unescape(re.sub(r"\s+", " ", m.group(1))).strip()[:400] if m else ""

    return {
        "page_title": grab(r"<title[^>]*>(.*?)</title>"),
        "page_description": grab(r'<meta[^>]+(?:name|property)=["\'](?:og:)?description["\'][^>]+content=["\'](.*?)["\']'),
    }


def facts(r):
    f = {
        "name": r["name"],
        "author": r.get("author"),
        "section": r["sectionLabel"],
        "level": r.get("level"),
        "listing": r.get("description"),
        "hardware": r.get("hardware"),
        "links": [l["label"] for l in r["links"]],
    }
    if r["links"]:
        f.update(page_meta(r["links"][0]["url"]))
    return {k: v for k, v in f.items() if v}


def validate(text, f):
    """Return a reason string if the summary must be rejected, else None."""
    t = text.strip()
    if not t or len(t.split()) > 45:
        return "length"
    if "—" in t or " – " in t:
        return "em dash"
    if HYPE.search(t):
        return "hype word"
    source = json.dumps(f, ensure_ascii=False)
    for num in re.findall(r"\d+(?:\.\d+)?", t):
        if num not in source:
            return f"number {num} not in input"
    if t.lower().startswith(f["name"].lower()) or t.lower().startswith("this resource"):
        return "starts with name"
    return None


def validate_short(text, desc, name=""):
    t = text.strip()
    if name and t.lower().startswith(name.lower()):
        return "starts with name"
    if not t or len(t) > CARD_MAX:
        return "length"
    if "\u2014" in t or " \u2013 " in t:
        return "em dash"
    if HYPE.search(t):
        return "hype word"
    for num in re.findall(r"\d+(?:\.\d+)?", t):
        if num not in desc:
            return f"number {num} not in description"
    return None


def ask_short(client, r):
    resp = client.converse(
        modelId=MODEL,
        messages=[{"role": "user", "content": [{"text": SHORT_PROMPT.format(name=r["name"], desc=r["description"])}]}],
        inferenceConfig={"maxTokens": 80, "temperature": 0.2},
    )
    t = resp["output"]["message"]["content"][0]["text"].strip().strip('"')
    # Models like to echo "Name: ..."; the card already shows the name.
    prefix = r["name"] + ":"
    return t[len(prefix):].strip() if t.lower().startswith(prefix.lower()) else t


def ask(client, f):
    resp = client.converse(
        modelId=MODEL,
        messages=[{"role": "user", "content": [{"text": PROMPT.format(facts=json.dumps(f, ensure_ascii=False, indent=1))}]}],
        inferenceConfig={"maxTokens": 160, "temperature": 0.2},
    )
    return resp["output"]["message"]["content"][0]["text"].strip().strip('"')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true", help="list what would be summarized")
    ap.add_argument("--only", help="one resource id")
    ap.add_argument(
        "--seed",
        help="URL of a deployed resources.json: its summaries are reused for rows whose hash still matches, "
        "so CI only asks the model about new or changed rows",
    )
    args = ap.parse_args()

    resources = json.load(open(RESOURCES))["resources"]
    store = json.load(open(STORE)) if os.path.exists(STORE) else {"items": {}}
    items = store.setdefault("items", {})
    card_store = json.load(open(CARD_STORE)) if os.path.exists(CARD_STORE) else {"items": {}}
    cards = card_store.setdefault("items", {})

    if args.seed:
        current = {r["id"]: r["hash"] for r in resources}
        try:
            req = urllib.request.Request(args.seed, headers={"User-Agent": "learn-riscv-summaries"})
            live = json.load(urllib.request.urlopen(req, timeout=20, context=ssl.create_default_context()))["resources"]
            reused = 0
            for r in live:
                if r.get("summary") and r.get("hash") and current.get(r["id"]) == r["hash"] and items.get(r["id"], {}).get("hash") != r["hash"]:
                    items[r["id"]] = {"hash": r["hash"], "summary": r["summary"], "model": "seed", "date": dt.date.today().isoformat()}
                    reused += 1
            cur_desc = {r["id"]: r.get("descHash") for r in resources}
            reused_cards = 0
            for r in live:
                if r.get("short") and r.get("descHash") and cur_desc.get(r["id"]) == r["descHash"] and cards.get(r["id"], {}).get("hash") != r["descHash"]:
                    cards[r["id"]] = {"hash": r["descHash"], "text": r["short"]}
                    reused_cards += 1
            print(f"seed: reused {reused} summaries and {reused_cards} card texts from {args.seed}")
        except Exception as e:  # noqa: BLE001 - first deploy, or the site is down
            print(f"seed: not used ({e})")

    todo = [r for r in resources if (args.only in (None, r["id"])) and items.get(r["id"], {}).get("hash") != r["hash"]]
    todo_short = [
        r for r in resources
        if (args.only in (None, r["id"])) and len(r.get("description") or "") > CARD_MAX and cards.get(r["id"], {}).get("hash") != r.get("descHash")
    ]
    print(f"{len(todo)} of {len(resources)} need a summary, {len(todo_short)} need a short card text")
    if args.dry_run or not (todo or todo_short):
        if not args.dry_run:
            save(store, items, card_store, cards, resources)
        return

    import boto3  # only needed when there is work to do

    client = boto3.client("bedrock-runtime", region_name=os.environ.get("AWS_REGION", "us-east-1"))

    def work(r):
        f = facts(r)
        try:
            text = ask(client, f)
        except Exception as e:  # noqa: BLE001
            return r, None, f"error {e}"
        return r, text, validate(text, f)

    stored = rejected = 0
    with cf.ThreadPoolExecutor(6) as ex:
        for r, text, why in ex.map(work, todo):
            if why:
                rejected += 1
                print(f"  rejected {r['id']}: {why}", file=sys.stderr)
                continue
            items[r["id"]] = {"hash": r["hash"], "summary": text, "model": MODEL, "date": dt.date.today().isoformat()}
            stored += 1

    def work_short(r):
        try:
            text = ask_short(client, r)
        except Exception as e:  # noqa: BLE001
            return r, None, f"error {e}"
        return r, text, validate_short(text, r["description"], r["name"])

    short_ok = short_bad = 0
    with cf.ThreadPoolExecutor(6) as ex:
        for r, text, why in ex.map(work_short, todo_short):
            if why:
                short_bad += 1
                print(f"  card text rejected {r['id']}: {why}", file=sys.stderr)
                continue
            cards[r["id"]] = {"hash": r["descHash"], "text": text.strip()}
            short_ok += 1

    save(store, items, card_store, cards, resources)
    print(f"stored {stored} summaries ({rejected} rejected), {short_ok} card texts ({short_bad} rejected)")


def save(store, items, card_store, cards, resources):
    # Drop entries for resources that left the README.
    live = {r["id"] for r in resources}
    for d in (items, cards):
        for k in [k for k in d if k not in live]:
            del d[k]
    store["note"] = "Generated by site/scripts/summarize.py. Edit a summary here by hand if needed; keep its hash."
    json.dump(store, open(STORE, "w"), indent=1, ensure_ascii=False, sort_keys=True)
    json.dump(card_store, open(CARD_STORE, "w"), indent=1, ensure_ascii=False, sort_keys=True)


if __name__ == "__main__":
    main()
