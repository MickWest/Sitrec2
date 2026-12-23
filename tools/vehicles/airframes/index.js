// All measured shapes. The key is the "airframe" value of a preset and of a saved recipe,
// so do not change a key. measuredAirframe.js explains the tables and builds the models.
import {AH64E} from "./ah64.js";
import {C130H, C130H_IRAN, C130J30} from "./c130.js";
import {CH47C_IRAN, CH47F} from "./ch47.js";
import {F15C, F15E, F15EX} from "./f15.js";
import {F16C} from "./f16.js";
import {F35A, F35B, F35C} from "./f35.js";
import {J11B, J15, J16, SU27, SU30SM, SU33, SU34, SU35} from "./flanker.js";
import {EA18G, F18C, F18E} from "./hornet.js";
import {JF17} from "./jf17.js";
import {MI24V} from "./mi24.js";
import {MI17} from "./mi8.js";
import {MIG29, MIG29_IRAN} from "./mig29.js";
import {T6A} from "./t6.js";
import {F5E, F5E_IRAN, KOWSAR, SAEQEH, T38C} from "./tiger.js";
import {MH60R, UH60M} from "./uh60.js";

export const AIRFRAMES = {
    jf17:JF17, f35a:F35A, f35b:F35B, f35c:F35C, f16c:F16C, f15c:F15C, f15e:F15E, f15ex:F15EX, f5e:F5E, f5e_iran:F5E_IRAN, saeqeh:SAEQEH, kowsar:KOWSAR, t38c:T38C, f18c:F18C, f18e:F18E, ea18g:EA18G,
    c130h:C130H, c130h_iran:C130H_IRAN, c130j30:C130J30,
    ah64e:AH64E, ch47f:CH47F, ch47c_iran:CH47C_IRAN, uh60m:UH60M, mh60r:MH60R, mi17:MI17, mi24v:MI24V,
    su27:SU27, su30sm:SU30SM, su33:SU33, su34:SU34, su35:SU35, j11b:J11B, j15:J15, j16:J16,
    mig29:MIG29, mig29_iran:MIG29_IRAN, t6a:T6A,
};
