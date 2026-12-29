export const style = `
.sit-timeline{position:fixed;display:flex;flex-direction:column;color:#e2e6ee;background:#171a20;
  font:12px system-ui,sans-serif;z-index:1100;box-sizing:border-box;border:1px solid #424853;
  --label:clamp(266px,24vw,360px);user-select:none;overflow:hidden;min-height:125px}
.sit-timeline *{box-sizing:border-box}
.sit-timeline :is(button,input,select):where(:not(.flat-slider)){font:inherit;color:inherit;background:#303641;border:1px solid transparent;
  padding:3px 6px;border-radius:4px;min-height:23px}
.sit-timeline button{cursor:pointer;white-space:nowrap}
.sit-timeline button:hover,.sit-timeline button:focus-visible{background:#455364;color:white}
.sit-timeline :is(input,select):where(:not(.flat-slider)){min-width:0;background:#14171c;border-color:#414855}
.sit-timeline input[type=number]{width:74px;font-variant-numeric:tabular-nums}
.sit-timeline button.on{color:#68d2ff;background:#20435a}
.sit-timeline .tools,.sit-timeline .label{display:flex;align-items:center;gap:4px;padding:4px 6px}
.sit-timeline .tools{background:#262b33;overflow:auto;min-height:36px}
.sit-timeline :is(.scene-tools,.script-tools,.clock-switch,.script-detail){display:flex;align-items:center;gap:4px}
.sit-timeline .clock-switch{gap:1px;margin-right:4px}
.sit-timeline:not(.script-mode) :is(.script-tools,.script-panel),
.sit-timeline.script-mode :is(.scene-tools,.transport,.rows,.inspector){display:none}
.sit-timeline .script-panel{display:flex;flex:1;min-height:0;flex-direction:column}
.sit-timeline .script-panel canvas{flex:1;min-height:0;width:100%;touch-action:none}
.sit-timeline .script-detail{min-height:34px;padding:5px 10px;white-space:nowrap;background:#242931}
.sit-timeline .script-detail span{overflow:hidden;text-overflow:ellipsis}
.sit-timeline .script-detail .script-caption{flex:1 1 auto;text-align:center;color:#ffbdd8}
.sit-timeline .script-detail .script-linked{flex:none;margin-right:6px;color:#65f5ff;font-weight:600}
.sit-timeline .script-tabs{max-width:170px}
.sit-timeline :is(.events,.media,.camera){height:24px}
.sit-timeline .event-name,.sit-timeline .event-info{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sit-timeline .event-name{color:#ffcf62}
.sit-timeline .markers .event-name{color:#5fdefc}
.sit-timeline .coverage .event-name{color:#98d8a1}
.sit-timeline .event-info,.sit-timeline .marker-name{flex:1;min-width:64px}
.sit-timeline .event-info{font-size:11px;color:#bbc5d5;text-align:right}
.sit-timeline strong{white-space:nowrap;padding:0 8px;letter-spacing:.2px}
.sit-timeline .grip{cursor:ns-resize;min-height:4px;background:#47505e;touch-action:none}
@media (pointer: coarse) {
  .sit-timeline .grip{min-height:12px;background:linear-gradient(#8292a7,#8292a7) center/48px 4px no-repeat #303641}
  .sit-timeline .tools{min-height:42px;overscroll-behavior:contain}
  .sit-timeline .tools button{min-height:32px}
  .sit-timeline .rows{overscroll-behavior:contain}
}
.sit-timeline .grip:hover{background:#55c6fa}
.sit-timeline .rows{overflow:auto;scrollbar-gutter:stable;flex:1}
.sit-timeline .row{display:grid;grid-template-columns:var(--label) 1fr;grid-template-rows:minmax(0,1fr);border-bottom:1px solid #343a44}
.sit-timeline .label{background:#242931;flex-wrap:wrap;align-content:center;overflow:hidden}
.sit-timeline .expanded{height:115px}
.sit-timeline .collapsed{height:23px}
.sit-timeline :is(.collapsed,.events,.media,.camera) .label{flex-wrap:nowrap;padding-block:0}
.sit-timeline :is(.collapsed,.media) label.enable-column{height:100%;flex-basis:28px}
.sit-timeline :is(.collapsed,.events,.media) .label>:is(button,.value){min-height:0;height:20px;padding-block:1px;margin-block:0}
.sit-timeline .enable-column{flex:0 0 40px;display:grid;place-items:center}
.sit-timeline label.enable-column{height:28px;cursor:pointer}
.sit-timeline .track-enable{width:15px;height:15px;min-height:0;padding:0;margin:0;accent-color:#56c6fa;cursor:pointer}
.sit-timeline .track-enable:disabled{cursor:default}
.sit-timeline .ruler .name{padding-left:26px}
.sit-timeline .row.selected .label{background:#2a3949}
.sit-timeline .name{flex:1;overflow:hidden;min-width:45px}
.sit-timeline .name div{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sit-timeline .path{font-size:10px;color:#abb4c2;direction:rtl;text-align:left}
.sit-timeline canvas{display:block;width:100%;height:100%;min-width:0;min-height:0;touch-action:none;cursor:crosshair}
.sit-timeline .ruler{position:sticky;top:0;background:#20252d;z-index:1;height:25px}
.sit-timeline .picker{position:absolute;top:41px;left:6px;width:min(540px,96%);max-height:calc(100% - 46px);
  overflow:auto;background:#252a32;border:1px solid #586372;padding:4px;z-index:3}
.sit-timeline .picker input{width:100%;position:sticky;top:0;padding:6px}
.sit-timeline .picker button{display:block;width:100%;text-align:left;margin-top:2px;white-space:normal}
.sit-timeline .hint{padding:14px;color:#b3bfce}
.sit-timeline .value{max-width:76px}
.sit-timeline .small{font-size:11px;display:flex;gap:3px;align-items:center;width:100%}
.sit-timeline .small select{flex:1}
.sit-timeline .small button{padding:2px 5px}
.sit-timeline [hidden]{display:none!important}
.sit-timeline .tools,.sit-timeline .inspector{flex-shrink:0;white-space:nowrap;scrollbar-width:thin}
.sit-timeline .media-options,.sit-timeline .inspector,.sit-timeline .check,.sit-timeline .inspector label{display:flex;align-items:center;gap:6px}
.sit-timeline .media-options{margin:0 8px;gap:12px}
.sit-timeline .transport{height:30px;flex:none;padding:4px 0 6px;background:#000}
.sit-timeline .transport canvas{cursor:default}
.sit-timeline .transport .flat-slider{margin:0}
.sit-timeline .check{cursor:pointer}
.sit-timeline .check input{margin:0;min-height:14px;accent-color:#63d1fe}
.sit-timeline .media-show{accent-color:var(--clip-color)}
.sit-timeline .media .label button{padding-inline:5px}
.sit-timeline .media .media-tag{color:var(--clip-color);font-weight:600}
.sit-timeline .media .media-name{background:transparent;min-width:0;flex:1;text-align:left;overflow:hidden;text-overflow:ellipsis}
.sit-timeline .media-length,.sit-timeline .clip-info,.sit-timeline .clock{font:11px system-ui;color:#bbc6d5;font-variant-numeric:tabular-nums}
.sit-timeline .camera{background:#1c2027}
.sit-timeline .camera .label{white-space:nowrap;gap:5px}
.sit-timeline .camera .label button,.sit-timeline .camera .label input{min-height:0;height:21px;padding-block:0}
.sit-timeline .camera .group-title{background:none;padding-left:2px}
.sit-timeline .camera .axis-links{display:flex;gap:2px;margin-right:auto}
.sit-timeline .camera .label .axis-links button{font-size:11px;padding-inline:4px}
.sit-timeline .camera .key-count{font-size:11px;color:#b5c3d4;margin-right:auto}
.sit-timeline .camera .check{font-size:11px;gap:3px}
.sit-timeline .camera-axis input.value{width:98px;max-width:98px;font-variant-numeric:tabular-nums}
.sit-timeline .camera-axis .path{direction:ltr}
.sit-timeline .camera-axis .small button{padding-inline:5px}
.sit-timeline .camera-axis .small{align-items:center;color:#b5c3d4;gap:5px}
.sit-timeline .camera-axis .small span{margin-right:auto}
.sit-timeline .expanded .label{container-type:inline-size}
.sit-timeline .graph-range{display:flex;align-items:center;width:100%;gap:3px;color:#c8d4e5;font-size:11px}
.sit-timeline .graph-range input[type=range]{flex:1;width:0;min-width:32px;padding:0;margin:0 3px;cursor:ew-resize}
.sit-timeline .graph-range input[type=number]{width:56px;padding-inline:3px;text-align:right;appearance:textfield}
.sit-timeline .graph-range input::-webkit-inner-spin-button{appearance:none}
.sit-timeline .graph-range button{padding-inline:4px}
@container (max-width:300px){.sit-timeline .graph-range .range-label{display:none}}
@container (max-width:240px){
  .sit-timeline .camera-axis .name{min-width:28px}
  .sit-timeline .camera-axis input.value{width:78px}
  .sit-timeline .graph-range{gap:1px}
  .sit-timeline .graph-range button{padding-inline:2px}
}
.sit-timeline .clock{min-width:66px;margin:0 6px}
.sit-timeline .inspector{padding:5px 6px;overflow:auto;background:#242931;border-top:1px solid #3c444f}
.sit-timeline .inspector input[type=number]{width:88px}
.sit-timeline .inspector input[type=datetime-local]{width:232px;color-scheme:dark}
.sit-timeline .clip-info{margin-left:auto;padding-inline:10px;white-space:pre}
.sit-timeline :disabled{opacity:.55}
@media(max-width:700px){.sit-timeline{--label:226px}.sit-timeline .media-length{display:none}}
@media(max-width:1400px){.sit-timeline .camera .key-count{display:none}.sit-timeline .camera .label{gap:2px}.sit-timeline .camera .label button{padding-inline:3px}}
@media(max-width:700px){.sit-timeline .camera .label .axis-links button{padding-inline:1px}}
.sit-timeline .collapsed .open-editor{padding-inline:4px;font-size:11px}
.sit-timeline .collapsed .label{gap:3px}
.sit-timeline .collapsed .label>button:not(.open-editor){padding-inline:3px}
.sit-timeline .collapsed .name{min-width:38px}
.sit-timeline .collapsed .value{flex-shrink:1}
.sit-timeline .expanded .small{white-space:nowrap}
.sit-timeline .expanded .small select{width:1px}
.sit-timeline .expanded .small button{padding-inline:4px}
.sit-timeline.track-editor{min-width:min(500px,100vw);max-width:100vw;max-height:100vh;min-height:195px;
  box-shadow:0 12px 38px #0009;border:1px solid #586375;--label:clamp(250px,26vw,310px)}
.sit-timeline.track-editor .tools strong{cursor:move;max-width:34vw;overflow:hidden;text-overflow:ellipsis;flex-shrink:0}
.sit-timeline.track-editor .tools .panel-actions{margin-left:auto;position:sticky;right:0;background:#262b33;display:flex;gap:4px}
.sit-timeline.track-editor .rows{display:flex;flex-direction:column;scrollbar-gutter:auto}
.sit-timeline.track-editor .ruler{flex:none}
.sit-timeline.track-editor .expanded{flex:1;min-height:115px;height:auto}
.sit-timeline.track-editor .expanded.dual{min-height:222px}
.sit-timeline.track-editor .axis-stack{display:grid;grid-auto-rows:1fr;overflow:hidden}
.sit-timeline.track-editor .axis-stack .label{border-left:3px solid transparent}
.sit-timeline.track-editor .axis-stack .active-axis{border-color:var(--axis-color);background:#2a3949}
.sit-timeline.track-editor .label .name{min-width:40px}
.sit-timeline.track-editor .ruler .label{flex-wrap:nowrap;white-space:nowrap;font-size:11px;color:#bdc9db}
.sit-timeline.track-editor .ruler button{padding:1px 5px}
.sit-timeline.track-editor .ruler .check{margin-left:auto}
.sit-timeline.track-editor .tools .clock{display:none}
@container (max-width:250px){
  .sit-timeline .expanded .small .key-count{font-size:10px;text-overflow:ellipsis;overflow:hidden}
  .sit-timeline .expanded .small button{padding-inline:2px}
}
`;
