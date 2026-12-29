"""Fail closed if any named action shares a rendered image or skeletal pose."""
from hashlib import sha256
import json

def digest(data):
    return sha256(data).hexdigest()

def validate_action_captures(captures):
    expected = {"aim", "fire", "reload", "walk", "rush", "cover"}
    if set(captures) != expected:
        raise AssertionError(f"Missing action captures: {expected-set(captures)}")
    prev_time, prev_serial = -1, -1
    seen = {key: {} for key in ("image_sha256", "squad_sha256", "pose_sha256")}
    for name, info in captures.items():
        if info["action"] != name or info["actor"] != 0:
            raise AssertionError(f"Wrong actor/action for {name}: {info}")
        if not info["time"] > max(prev_time, info["before"]) or not info["renderSerial"] > prev_serial:
            raise AssertionError(f"Time or render did not advance for {name}")
        prev_time, prev_serial = info["time"], info["renderSerial"]
        if name == "fire" and info["recoil"] < .4:
            raise AssertionError("Firing pose missing recoil")
        for key, mapping in seen.items():
            value = info[key]
            if value in mapping:
                raise AssertionError(f"Duplicate {key}: {name} and {mapping[value]}")
            mapping[value] = name
    return True

def pose_digest(pose):
    return digest(json.dumps(pose, separators=(",", ":"), allow_nan=False).encode())
