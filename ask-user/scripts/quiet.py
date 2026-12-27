"""One workspace-local, short-lived mailbox per ask-user card."""
import json
import re
import sys
import time
import uuid
from pathlib import Path


def create(root):
    box = root / ('.ask-user-' + uuid.uuid4().hex)
    box.mkdir(mode=0o700)
    (box / 'open').touch()
    return box


def wait(box, seconds=90):
    if not re.fullmatch(r'\.ask-user-[a-f0-9]{32}', box.name) or box.is_symlink() or not (box / 'open').is_file():
        raise ValueError('Invalid or closed mailbox')
    answer = box / 'answer'
    end = time.monotonic() + seconds
    try:
        while True:
            if answer.is_file() and not answer.is_symlink():
                if answer.stat().st_size > 65536:
                    return {'status': 'oversize'}
                try:
                    data = json.loads(answer.read_bytes())
                except (UnicodeError, json.JSONDecodeError):
                    data = None  # writer may still be flushing
                if isinstance(data, dict) and data.get('id') == box.name and isinstance(data.get('text'), str) and data['text'].strip():
                    return {'status': 'answered', 'text': data['text']}
            if time.monotonic() >= end:
                return {'status': 'timeout'}
            time.sleep(0.25)
    finally:
        (box / 'open').unlink(missing_ok=True)
        answer.unlink(missing_ok=True)
        box.rmdir()


if __name__ == '__main__':
    root = Path.cwd()
    if root.parent.name != 'workspace' or root.parent.parent.name != 'scripting-agent':
        raise SystemExit('Run in the current Agent workspace')
    if sys.argv[1:] == ['new']:
        print(json.dumps({'mailbox': str(create(root))}))
    elif len(sys.argv) in (3, 4) and sys.argv[1] == 'wait':
        box = Path(sys.argv[2])
        if box.parent != root:
            raise SystemExit('Wrong workspace')
        seconds = int(sys.argv[3]) if len(sys.argv) == 4 else 90
        if not 1 <= seconds <= 300:
            raise SystemExit('Timeout must be 1..300 seconds')
        print(json.dumps(wait(box, seconds), ensure_ascii=False))
    else:
        raise SystemExit('new | wait <mailbox> [seconds]')
