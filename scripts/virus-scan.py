#!/usr/bin/env python3
"""Has VirusTotal scan the files given and says what each scanner found. Fails when one of the scanners most players have flags a file or gives
no answer, so the release job won't publish it. Needs a free VirusTotal key in VIRUSTOTAL_API_KEY. The files become visible to VirusTotal's users."""
import hashlib, json, os, sys, time, urllib.error, urllib.request, uuid

MUST_PASS = ["Microsoft", "Kaspersky", "BitDefender"]
SITE = os.environ.get("VIRUSTOTAL_SITE", "https://www.virustotal.com")  # another one only for testing
PAUSE = float(os.environ.get("VIRUSTOTAL_PAUSE", 20))  # a free key allows four requests a minute
LONGEST = 15 * 60

def ask(path, body=None, kind=None):
    request = urllib.request.Request(f"{SITE}/api/v3/{path}", data=body)
    request.add_unredirected_header("x-apikey", os.environ["VIRUSTOTAL_API_KEY"])
    if kind: request.add_header("Content-Type", kind)
    for left in (3, 2, 1, 0):
        time.sleep(PAUSE)
        try:
            with urllib.request.urlopen(request, timeout=120) as reply: return json.load(reply)["data"]
        except urllib.error.HTTPError as error:
            if error.code in (401, 403): sys.exit("VirusTotal doesn't accept the key.")
            problem = f"VirusTotal answered {error.code}."
        except (OSError, ValueError, KeyError): problem = "VirusTotal didn't answer."
        if not left: sys.exit(problem)
        print(problem, "Trying again.", flush=True)

def scan(file):
    content = open(file, "rb").read()
    name, edge = os.path.basename(file), uuid.uuid4().hex
    head = f'--{edge}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\nContent-Type: application/octet-stream\r\n\r\n'
    analysis = ask("files", head.encode() + content + f"\r\n--{edge}--\r\n".encode(), f"multipart/form-data; boundary={edge}")["id"]
    start = time.monotonic()
    while (answer := ask(f"analyses/{analysis}")["attributes"])["status"] != "completed":
        if time.monotonic() - start > LONGEST: sys.exit(f"VirusTotal took too long over {name}.")
    results = answer["results"]
    flagged = {who: r["result"] or r["category"] for who, r in sorted(results.items()) if r["category"] in ("malicious", "suspicious")}
    answered = sum(r["category"] in ("malicious", "suspicious", "undetected", "harmless") for r in results.values())
    digest = hashlib.sha256(content).hexdigest()
    lines = [f"### {name}: {len(flagged)} of {answered} flag it", f"SHA-256 {digest}", f"https://www.virustotal.com/gui/file/{digest}"]
    lines += [f"- {who}: {what}" for who, what in flagged.items()]
    bad = [who for who in MUST_PASS if who in flagged]
    silent = [who for who in MUST_PASS if results.get(who, {}).get("category") not in ("malicious", "suspicious", "undetected", "harmless")]
    if bad: lines.append(f"Not to be published: flagged by {', '.join(bad)}.")
    if silent: lines.append(f"Not to be published: no answer from {', '.join(silent)}.")
    print("\n".join(lines), flush=True)
    if summary := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(summary, "a") as page: page.write("\n\n".join(lines) + "\n\n")
    return not bad and not silent

if not os.environ.get("VIRUSTOTAL_API_KEY"): sys.exit("There is no VirusTotal key. Add it as the repository secret VIRUSTOTAL_API_KEY.")
sys.exit(0 if all([scan(file) for file in sys.argv[1:]]) else 1)
