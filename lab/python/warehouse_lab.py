"""Warehouse lab from Python. Standard library only; the simulation itself runs in Node.

    from warehouse_lab import Lab
    lab = Lab()
    answer = lab.run(trial={"pickers": 4}, variants=[{"name": "five", "pickers": 5}])
    print(lab.people("orders.csv", deadline="11:30")["text"])

Every tool in `node lab/cli.js` is a method. `lab.schema("run")` shows what one accepts.
"""
import json
import subprocess
from pathlib import Path

CLI = Path(__file__).resolve().parents[1] / "cli.js"


class LabError(RuntimeError):
    """The lab refused the input or could not finish; the message says why."""


class Lab:
    def __init__(self, folder=".", node="node", jobs=3):
        self.folder, self.node, self.jobs = Path(folder).resolve(), node, jobs  # file names are relative to folder

    def _node(self, *args, text=None):
        done = subprocess.run([self.node, str(CLI), *args], input=text, capture_output=True, encoding="utf-8", cwd=self.folder)
        if done.returncode:
            lines = [line for line in done.stderr.splitlines() if not line.endswith(" trials")]
            raise LabError("\n".join(lines).removeprefix("Error: ") or f"node ended with code {done.returncode}")
        return done.stdout

    def call(self, tool, *file, **given):
        """lab.people("orders.csv", deadline="11:30"): a tool that takes a file takes it first, as on the command line."""
        if len(file) > 1:
            raise LabError("one file at most")
        if file:
            flags = [x for k, v in given.items() for x in ("--" + k, json.dumps(v))]
            return json.loads(self._node(tool, str(file[0]), "--json", "--jobs", str(self.jobs), *flags))
        return json.loads(self._node(tool, "-", "--jobs", str(self.jobs), text=json.dumps(given)))

    def schema(self, tool):
        return json.loads(self._node(tool, "--help").split("\n\n", 1)[1])

    def __getattr__(self, tool):
        if tool.startswith("_"):
            raise AttributeError(tool)
        return lambda *file, **given: self.call(tool, *file, **given)
