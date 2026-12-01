#!/usr/bin/env python3
"""Turn wrangler's sqlite_master rows into CREATE INDEX statements.

`wrangler d1 export --table X` writes X's CREATE TABLE and its rows but none of
its indexes. Restoring such a dump gives you a database that answers queries
correctly and slowly, with every UNIQUE constraint missing — so a duplicate
vendor email, a squatted store slug or a replayed enquiry token would all be
accepted. This file exists to put them back.
"""
import json
import sys

rows = json.load(open(sys.argv[1]))[0]["results"]
out, count_path = sys.argv[2], sys.argv[3]

with open(out, "w", encoding="utf-8") as fh:
    for row in rows:
        name = row["name"]
        ddl = (row.get("sql") or "").strip()
        if not ddl:
            continue
        fh.write("-- index: " + name + "\n")
        fh.write(ddl + ";\n")

with open(count_path, "w", encoding="utf-8") as fh:
    fh.write(str(len(rows)))

print("    " + str(len(rows)) + " indexes")
