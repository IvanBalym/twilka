import { AdditiveAnimationBlendMode, AnimationClip, Euler, Quaternion, QuaternionKeyframeTrack } from "three";

// Local rotations in degrees, layered over the live locomotion/strike clips.
// All curves start and end at identity so switching back leaves no residual pose.
type Pose = [number, number, number];
const rest: Pose = [0, 0, 0];
function motion(name: string, times: number[], bones: Record<string, Pose[]>) {
  const tracks = Object.entries(bones).map(([bone, poses]) => {
    const toRad = Math.PI / 180;
    const values = poses.flatMap(([x, y, z]) =>
      new Quaternion().setFromEuler(new Euler(x * toRad, y * toRad, z * toRad)).toArray());
    return new QuaternionKeyframeTrack(bone + ".quaternion", times, values);
  });
  return new AnimationClip(name, -1, tracks, AdditiveAnimationBlendMode);
}

export const flourishes = {
  brace: motion("Brace", [0,.09,.18,.35,.5], {
    chest: [rest,[-8,-9,0],[12,6,0],[6,4,0],rest],
    head: [rest,[4,6,0],[-7,-4,0],[-2,-3,0],rest],
    upperarml: [rest,[0,8,9],[0,-17,12],[0,-10,8],rest],
  }),
  channel: motion("Channel", [0,.14,.25,.33,.52], {
    spine: [rest,[-6,0,0],[-10,0,0],[7,0,0],rest],
    head: [rest,[-8,0,0],[-14,0,0],[2,0,0],rest],
    upperarml: [rest,[0,0,12],[0,0,23],[0,0,10],rest],
    upperarmr: [rest,[0,0,-12],[0,0,-23],[0,0,-10],rest],
  }),
  cleave: motion("Cleave", [0,.095,.175,.29,.49], {
    chest: [rest,[-4,-15,-4],[6,14,4],[5,9,3],rest],
    head: [rest,[3,10,1],[-3,-7,0],[-2,-5,0],rest],
  }),
};
