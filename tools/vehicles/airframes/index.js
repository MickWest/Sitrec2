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
import {TYPHOON} from "./typhoon.js";
import {J10C} from "./j10.js";
import {J20} from "./j20.js";
import {J7G, MIG21BIS} from "./mig21.js";
import {AH1Z, UH1Y} from "./viper.js";
import {AH1J_IRAN} from "./cobra.js";
import {NH90} from "./nh90.js";
import {C295} from "./c295.js";
import {SU25} from "./su25.js";
import {RAFALEB, RAFALEC} from "./rafale.js";
import {C17} from "./c17.js";
import {AN26} from "./an26.js";
import {SU24M, SU24_IRAN} from "./su24.js";
import {MIRAGE2000} from "./mirage.js";
import {MIG23} from "./mig23.js";
import {MIG31} from "./mig31.js";
import {SU57} from "./su57.js";
import {F22A} from "./f22.js";
import {F4E, F4E_IRAN} from "./phantom.js";
import {B1B} from "./b1.js";
import {B2A} from "./b2.js";
import {B52H} from "./b52.js";
import {C5M} from "./c5.js";
import {TU160} from "./tu160.js";
import {TU95MS} from "./tu95.js";
import {AN124} from "./an124.js";
import {AW101} from "./aw101.js";
import {KA27} from "./ka27.js";
import {H225M} from "./h225.js";
import {CH53K} from "./ch53.js";
import {AW159} from "./aw159.js";
import {Z8} from "./z8.js";
import {A10C} from "./a10.js";
import {M346, YAK130, YAK130_IRAN} from "./yak130.js";
import {GRIPENC, GRIPENE} from "./gripen.js";
import {TORNADO} from "./tornado.js";
import {HARRIER} from "./harrier.js";
import {JAGUAR} from "./jaguar.js";
import {HAWK} from "./hawk.js";
import {H6K} from "./h6.js";
import {A50, IL76, IL78} from "./il76.js";
import {F14A, F14A_IRAN} from "./f14.js";
import {U2S} from "./u2.js";
import {PC7_IRAN} from "./pc7.js";
import {MI28N} from "./mi28.js";
import {E2D} from "./e2.js";
import {E3, KC135R} from "./boeing707.js";
import {V22} from "./v22.js";
import {MI26} from "./mi26.js";
import {TIGER} from "./tiger665.js";
import {Z10, Z19} from "./z10.js";
import {KA52} from "./ka52.js";
import {K8} from "./k8.js";
import {L15} from "./l15.js";
import {JH7A} from "./jh7.js";
import {J8F} from "./j8.js";
import {Y20, YY20} from "./y20.js";
import {PC21} from "./pc21.js";
import {MH60R, UH60M, Z20} from "./uh60.js";
import {AN12, KJ200, KJ500, Y8, Y9} from "./an12.js";
import {P3C, P3F_IRAN} from "./p3.js";
import {ATLANTIQUE2} from "./atlantique.js";
import {C27J} from "./c27.js";
import {A400M} from "./a400m.js";
import {TU22M3} from "./tu22.js";
import {GLOBALEYE} from "./globaleye.js";
import {YASIN} from "./yasin.js";
import {RQ4B} from "./rq4.js";
import {CH4B, MOHAJER6, MQ9A, ORION, SHAHED129, WINGLOONG2} from "./uav.js";
import {NEURON, S70} from "./ucav.js";
import {A330MRTT, E7A, KC46A, P8A} from "./twinjets.js";
import {BELL206, BELL407, BELL505} from "./bell.js";
import {R22, R44, R66} from "./robinson.js";
import {H125, H130} from "./ecureuil.js";
import {H135, H145, H160} from "./h135.js";
import {AW109, AW139} from "./agusta.js";
import {S76, S92} from "./sikorsky.js";
import {CRJ700, FALCON900, GULFSTREAM} from "./bizjet.js";
import {ATR72, DC3, KINGAIR} from "./propliner.js";

export const AIRFRAMES = {
    jf17:JF17, f35a:F35A, f35b:F35B, f35c:F35C, f16c:F16C, f15c:F15C, f15e:F15E, f15ex:F15EX, f5e:F5E, f5e_iran:F5E_IRAN, saeqeh:SAEQEH, kowsar:KOWSAR, t38c:T38C, f18c:F18C, f18e:F18E, ea18g:EA18G,
    c130h:C130H, c130h_iran:C130H_IRAN, c130j30:C130J30,
    ah64e:AH64E, ch47f:CH47F, ch47c_iran:CH47C_IRAN, uh60m:UH60M, mh60r:MH60R, mi17:MI17, mi24v:MI24V,
    su27:SU27, su30sm:SU30SM, su33:SU33, su34:SU34, su35:SU35, j11b:J11B, j15:J15, j16:J16,
    mig29:MIG29, mig29_iran:MIG29_IRAN, t6a:T6A,
    mig21bis:MIG21BIS, j7g:J7G,
    ah1z:AH1Z, uh1y:UH1Y,
    ah1j_iran:AH1J_IRAN,
    typhoon:TYPHOON,
    j10c:J10C,
    j20:J20,
    nh90:NH90,
    c295:C295,
    su25:SU25,
    mirage2000:MIRAGE2000,
    rafalec:RAFALEC, rafaleb:RAFALEB,
    c17:C17,
    an26:AN26,
    su24m:SU24M, su24_iran:SU24_IRAN,
    mig23:MIG23,
    mig31:MIG31,
    su57:SU57,
    f22a:F22A,
    f4e:F4E, f4e_iran:F4E_IRAN,
    b1b:B1B,
    b2a:B2A,
    b52h:B52H,
    c5m:C5M,
    tu160:TU160,
    tu95ms:TU95MS,
    an124:AN124,
    aw101:AW101,
    ka27:KA27,
    h225m:H225M,
    ch53k:CH53K,
    aw159:AW159,
    z8:Z8,
    a10c:A10C,
    yak130:YAK130, yak130_iran:YAK130_IRAN, m346:M346,
    gripenc:GRIPENC, gripene:GRIPENE,
    tornado:TORNADO,
    harrier:HARRIER,
    jaguar:JAGUAR,
    hawk:HAWK,
    h6k:H6K,
    il76:IL76, il78:IL78, a50:A50,
    f14a:F14A, f14a_iran:F14A_IRAN,
    u2s:U2S,
    pc7_iran:PC7_IRAN,
    mi28n:MI28N,
    e2d:E2D,
    kc135r:KC135R, e3:E3,
    v22:V22,
    mi26:MI26,
    tiger:TIGER,
    z10:Z10, z19:Z19,
    ka52:KA52,
    k8:K8,
    l15:L15,
    jh7a:JH7A,
    j8f:J8F,
    y20:Y20, yy20:YY20,
    pc21:PC21,
    z20:Z20,
    an12:AN12, y8:Y8, y9:Y9, kj200:KJ200, kj500:KJ500,
    p3c:P3C, p3f_iran:P3F_IRAN,
    atlantique2:ATLANTIQUE2,
    c27j:C27J,
    a400m:A400M,
    tu22m3:TU22M3,
    globaleye:GLOBALEYE,
    yasin:YASIN,
    rq4b:RQ4B,
    mq9a:MQ9A, wingloong2:WINGLOONG2, ch4b:CH4B, orion:ORION, shahed129:SHAHED129, mohajer6:MOHAJER6,
    neuron:NEURON, s70:S70,
    e7a:E7A, p8a:P8A, kc46a:KC46A, a330mrtt:A330MRTT,
    bell206:BELL206, bell407:BELL407, bell505:BELL505,
    r22:R22, r44:R44, r66:R66,
    h125:H125, h130:H130,
    h135:H135, h145:H145, h160:H160,
    aw109:AW109, aw139:AW139,
    s76:S76, s92:S92,
    gulfstream:GULFSTREAM, crj700:CRJ700, falcon900:FALCON900,
    atr72:ATR72, dc3:DC3, kingair:KINGAIR,
};
