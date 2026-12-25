"""Purges packages the desktop never loads and removes them from what the remaining packages declare they need, so apt
still sees a consistent system and installs them again when a new program asks for them."""
import re
import subprocess
import sys

STATUS = "/var/lib/dpkg/status"
dropped = set(sys.argv[1:])


def without_dropped(field: re.Match[str]) -> str:
    name, value = field.groups()
    kept = []
    for dependency in value.split(","):
        choices = [choice.strip() for choice in dependency.split("|")]
        choices = [choice for choice in choices if re.split(r"[ (:]", choice)[0] not in dropped]
        if choices:
            kept.append(" | ".join(choices))
    return f"{name}: {', '.join(kept)}\n" if kept else ""


subprocess.run(["dpkg", "--purge", "--force-depends", *sorted(dropped)], check=True)
with open(STATUS, encoding="utf-8") as file:
    status = file.read()
status = re.sub(r"^(Depends|Pre-Depends|Recommends): (.*)\n", without_dropped, status, flags=re.MULTILINE)
with open(STATUS, "w", encoding="utf-8") as file:
    file.write(status)
subprocess.run(["apt-get", "check"], check=True)
