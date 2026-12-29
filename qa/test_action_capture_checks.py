import copy
import unittest
from action_capture_checks import validate_action_captures, digest, pose_digest

class CaptureGuardTests(unittest.TestCase):
    def setUp(self):
        self.frames = {name: dict(actor=0, action=name, before=i, time=i+.1,
                       renderSerial=i+1, recoil=1 if name=="fire" else 0,
                       image_sha256=digest(name.encode()),
                       squad_sha256=digest(("crop-"+name).encode()),
                       pose_sha256=pose_digest([i,0,1]))
                       for i,name in enumerate(("aim","fire","reload","walk","rush","cover"))}
    def test_distinct_frames(self):
        self.assertTrue(validate_action_captures(self.frames))
    def test_duplicate_image_or_crop_or_pose(self):
        for key in ("image_sha256", "squad_sha256", "pose_sha256"):
            broken=copy.deepcopy(self.frames)
            broken["reload"][key]=broken["fire"][key]
            with self.assertRaisesRegex(AssertionError, "Duplicate"):
                validate_action_captures(broken)
    def test_no_time_advance(self):
        self.frames["reload"]["time"]=self.frames["reload"]["before"]
        with self.assertRaisesRegex(AssertionError,"advance"):
            validate_action_captures(self.frames)
    def test_wrong_state(self):
        self.frames["reload"]["action"]="cover"
        with self.assertRaisesRegex(AssertionError,"Wrong actor/action"):
            validate_action_captures(self.frames)
if __name__=="__main__":
    unittest.main()
