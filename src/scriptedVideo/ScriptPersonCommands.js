// Plain-data command definitions also used inside the scheduling worker.
// All world-space geometry stays on the rendering thread.
import {personFields} from "../../tools/vehicles/personParameters.js";
import {smooth} from "./ScriptMath";

const args = [
    {name:"target",type:"string",default:"look"},
    {name:"secs",type:"number",field:"dur",role:"dur",required:true},
    {name:"options",default:{}},
];

function validate(fields, checks) {
    return (e,error) => {
        if (!e.target.trim() || ["main","mainCamera"].includes(e.target)) return error("Choose a witness camera");
        if (!e.options || typeof e.options !== "object" || Array.isArray(e.options)) return error("Expected an options object");
        for (const [key,x] of Object.entries(e.options)) {
            if (!Object.hasOwn(fields,key)) return error("Unknown option: " + key);
            if (!fields[key](x)) return error("Invalid value for " + key);
        }
        return checks(e,error);
    };
}

const appearance = {};
for (const f of personFields) {
    // The camera drives the pose. Phone tilt and roll in the object picker
    // describe an independent standing figure, not a camera override.
    if (["phoneTilt","phoneRoll","holdingPhone","armPose","gaze","headTurn","stride"].includes(f.key)) continue;
    if (f.type === "number") appearance[f.key] = n => Number.isFinite(n) && n >= f.min && n <= f.max;
    if (f.type === "color") appearance[f.key] = x => typeof x === "string" && /^#[0-9a-f]{6}$/i.test(x);
    if (f.type === "select") appearance[f.key] = x => Object.hasOwn(f.options,x);
    if (f.type === "checkbox") appearance[f.key] = x => typeof x === "boolean";
}
// Scripts from before the weight option give the build of the body.
appearance.build = n => Number.isFinite(n) && n >= .84 && n <= 1.24;
const video = x => typeof x === "string" && !!x.trim();

export const personCommands = {
    person:{
        args, cameraBeat:false, color:"#ad6b43", label:e => "Person · " + e.target,
        finish:validate({...appearance,video,label:x => typeof x === "string",
            raise:x => Array.isArray(x) && x.length===2 && x.every(Number.isFinite) && x[0]>=0 && x[1]>x[0]
        }, (e,error) => {
            if (e.dur<=0) return error("A person needs a positive duration");
            if (e.options.raise?.[1] > e.dur) return error("Finish raising the phone within the cue");
            return e;
        })
    },
    phoneCamera:{
        args, cameraBeat:true, color:"#367a9e",
        label:e => e.options.enter ? "Into phone" : "Phone · " + e.target,
        finish:validate({
            right:Number.isFinite, back:Number.isFinite, up:Number.isFinite, aim:Number.isFinite,
            fov:n => Number.isFinite(n) && n>=1 && n<=160,
            enter:x => typeof x === "boolean"
        }, (e,error) => {
            if (e.options.enter && Object.keys(e.options).length>1) return error("The lens supplies position and FOV on entry");
            if (!e.options.enter && !(e.options.right || (e.options.back ?? 2) || (e.options.up??0) !== (e.options.aim??0)))
                return error("The phone camera needs a viewing distance");
            return e;
        }),
        prepare(e,ctx) {
            const pose = ctx.phonePose(e,1);
            if (!pose) { e.invalid = true; return ctx.startPose; }
            return pose;
        },
        sample(e,ctx) { return ctx.phonePose(e,smooth(ctx.localT)) || ctx.sp; }
    },
};
