/* ---------------------------------------------------------------- Effect Controls */
const TL_FX_ROWS = {
  pos: { label: 'Position', min: -1920, max: 3840, step: 0.1 }, scale: { label: 'Scale', min: 0, max: 400, step: 0.1, nmax: 2000 },
  scaleH: { label: 'Scale Height', min: 0, max: 400, step: 0.1, nmax: 2000 }, scaleW: { label: 'Scale Width', min: 0, max: 400, step: 0.1, nmax: 2000 },
  rot: { label: 'Rotation', min: -360, max: 360, step: 0.1, nmax: 36000, nmin: -36000, unit: '°' }, opacity: { label: 'Opacity', min: 0, max: 100, step: 0.1, unit: '%' },
  volume: { label: 'Volume', min: 0, max: 200, step: 1, unit: '%' },
};
function tlRowHTML(prop, kf = true) {
  const r = TL_FX_ROWS[prop];
  const nums = prop === 'pos'
    ? `<div style="display:flex;flex-direction:column;gap:4px;min-width:0"><input type="range" data-k="pos.0" min="${r.min}" max="${r.max}" step="1"><input type="range" data-k="pos.1" min="-1080" max="3840" step="1"></div>
       <div style="display:flex;flex-direction:column;gap:4px"><input type="number" data-n="pos.0" step="0.1"><input type="number" data-n="pos.1" step="0.1"></div>`
    : `<input type="range" data-k="${prop}" min="${r.min}" max="${r.max}" step="${r.step}"><input type="number" data-n="${prop}" step="${r.step}">`;
  return `<div class="fxr" data-row="${prop}"><button class="sw${kf ? '' : ' na'}" data-sw="${prop}" title="Toggle animation: keyframes for ${r.label}">&#9201;</button><span class="fl">${r.label}</span>${nums}` +
    `<span class="kfnav"><button data-kp="${prop}" title="Previous keyframe">&#9664;</button><button class="kt" data-kt="${prop}" title="Add / remove a keyframe here">&#9670;</button><button data-kn="${prop}" title="Next keyframe">&#9654;</button></span></div>`;
}
const tlSlider = (k, label, min, max, step, unit) => `<div class="fxr" data-row="${k}"><span></span><span class="fl">${label}</span><input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}"><input type="number" data-n="${k}" step="${step}"><span></span></div>`;
$('#tl-fxbody').innerHTML = `<div class="tl-fx-none" id="tl-fx-none">Select a clip on the timeline to see its<br><b>Motion, Opacity, Time Remapping, Audio, Crop</b> and <b>Effects</b>.<br>Select a text layer for <b>Text</b> and <b>Animation</b> (add one with <b>T</b>).<br><br>&#9201; = stopwatch: turn on keyframes.</div>
<div id="tl-fx-on" class="hidden" style="display:flex;flex-direction:column;gap:7px">
<div class="tl-trbox hidden" id="tl-tr-box"><div class="row" style="gap:8px;flex-wrap:wrap"><b>Transition at the start</b><select id="tl-tr-type" title="How this clip comes in from the clip before it"></select><label class="chk" id="tl-tr-pl" title="Slams into the cut instead of gliding (camera moves); snaps the shape open and the new clip lands (shapes)"><input type="checkbox" id="tl-tr-p"> Punch</label><label class="chk" id="tl-tr-zl" title="The old clip pushes in while the shape opens"><input type="checkbox" id="tl-tr-z"> Zoom</label><span class="spacer"></span><button class="btn sm" id="tl-tr-del">Remove</button></div>
  <div class="srow" title="How long the transition lasts: shorter = faster"><span class="sl" style="min-width:74px">Length</span><input type="range" id="tl-tr-n" min="4" max="45" step="1" value="14"><span class="val" id="tl-tr-nv"></span></div>
  <div class="srow hidden" id="tl-tr-crow" title="The colour of the flash"><span class="sl" style="min-width:74px">Colour</span><input type="color" id="tl-tr-c" value="#e8102a"><span class="val" id="tl-tr-cv"></span></div>
  <div class="srow hidden" id="tl-tr-erow" title="How the effect moves through its time. 0 = at an even pace. 100 = it starts and ends slowly and rushes through the middle."><span class="sl" style="min-width:74px">Easing</span><input type="range" id="tl-tr-e" min="0" max="100" step="5" value="0"><span class="val" id="tl-tr-ev"></span></div>
  <div class="tl-fxnote" id="tl-tr-note"></div></div>
<div class="row" id="tl-pre-row" style="gap:8px;flex-wrap:wrap"><button class="btn sm" id="tl-pre-save" title="Saves this clip's effects, colour, style and animation as a preset. It appears under My Presets in the Effects tab, ready to drop on any clip.">&#9733; Save as Preset</button>
  <span class="row hidden" id="tl-pre-form" style="gap:6px;flex:1;min-width:200px"><input type="text" id="tl-pre-name" maxlength="40" placeholder="Name of the preset" spellcheck="false" style="flex:1;min-width:0"><button class="btn sm primary" id="tl-pre-ok">Save</button><button class="btn sm" id="tl-pre-no">Cancel</button></span></div>
<div class="tl-fxnote hidden" id="tl-adj-note"><b>Adjustment Layer.</b> Whatever you put on it (effects from the library, Color, Adjust, Opacity) changes every clip on the tracks below it, for as long as this layer lasts. Trim or move it like a clip.</div>
<details class="adv" id="tl-s-text" open><summary>Text</summary><div class="advbody tl-txt">
    <div class="row" style="gap:8px;align-items:center"><button class="btn sm" id="tl-t-behind" title="Depth: the text slips between the shot under it and the person / character in that shot">&#9707; Put it behind the subject</button><span class="sub" id="tl-t-behind-st"></span></div>
  <textarea class="im-txt" id="tl-t-text" rows="2" spellcheck="false" placeholder="Type your text"></textarea>
  <div class="srow"><span class="sl">Font</span><select class="seqsel" id="tl-t-font" style="flex:1;min-width:0">${IM_FONTS.map(f => `<option value="${f}" style="font-family:'${f}'">${f}</option>`).join('')}</select></div>
  <div class="srow"><span class="sl">Size</span><input type="range" id="tl-t-size" min="8" max="400" step="1"><span class="val" id="tl-t-size-v"></span></div>
  <div class="colrow">Colour <input type="color" id="tl-t-color"><label class="chk"><input type="checkbox" id="tl-t-bold"> Bold</label><label class="chk"><input type="checkbox" id="tl-t-italic"> Italic</label></div>
  <div class="seg mini" id="tl-t-align"><button data-a="left">Left</button><button data-a="center">Centre</button><button data-a="right">Right</button></div>
  <div class="srow"><span class="sl">Line spacing</span><input type="range" id="tl-t-lh" min="0.7" max="2.5" step="0.05"><span class="val" id="tl-t-lh-v"></span></div>
  <details class="adv"><summary>Outline <span class="tagc hidden" id="tl-t-ol-tag">on</span></summary><div class="advbody">
    <div class="bigrow vrow"><label class="switch"><input type="checkbox" id="tl-t-ol-on"><span></span></label><span><b>Outline</b></span></div>
    <div class="srow"><span class="sl">Thickness</span><input type="range" id="tl-t-ol-w" min="1" max="40" step="1"><span class="val" id="tl-t-ol-w-v"></span></div>
    <div class="colrow">Colour <input type="color" id="tl-t-ol-c"></div></div></details>
  <details class="adv"><summary>Drop shadow <span class="tagc hidden" id="tl-t-sh-tag">on</span></summary><div class="advbody">
    <div class="bigrow vrow"><label class="switch"><input type="checkbox" id="tl-t-sh-on"><span></span></label><span><b>Drop shadow</b></span></div>
    <div class="srow"><span class="sl">Offset &harr;</span><input type="range" id="tl-t-sh-x" min="-80" max="80" step="1"><span class="val" id="tl-t-sh-x-v"></span></div>
    <div class="srow"><span class="sl">Offset &#8597;</span><input type="range" id="tl-t-sh-y" min="-80" max="80" step="1"><span class="val" id="tl-t-sh-y-v"></span></div>
    <div class="srow"><span class="sl">Blur</span><input type="range" id="tl-t-sh-b" min="0" max="80" step="1"><span class="val" id="tl-t-sh-b-v"></span></div>
    <div class="srow"><span class="sl">Opacity</span><input type="range" id="tl-t-sh-op" min="0" max="100" step="5"><span class="val" id="tl-t-sh-op-v"></span></div>
    <div class="colrow">Colour <input type="color" id="tl-t-sh-c"></div></div></details>
  <details class="adv"><summary>Glow (neon) <span class="tagc hidden" id="tl-t-gl-tag">on</span></summary><div class="advbody">
    <div class="bigrow vrow"><label class="switch"><input type="checkbox" id="tl-t-gl-on"><span></span></label><span><b>Glow</b> &mdash; a neon halo</span></div>
    <div class="srow"><span class="sl">Size</span><input type="range" id="tl-t-gl-s" min="2" max="120" step="1"><span class="val" id="tl-t-gl-s-v"></span></div>
    <div class="srow"><span class="sl">Strength</span><input type="range" id="tl-t-gl-k" min="1" max="6" step="1"><span class="val" id="tl-t-gl-k-v"></span></div>
    <div class="colrow">Colour <input type="color" id="tl-t-gl-c"></div></div></details>
    <details class="adv"><summary>Fill &middot; gradient &amp; texture <span class="tagc hidden" id="tl-t-fi-tag">on</span></summary><div class="advbody">
      <div class="srow"><span class="sl">Fill</span><div class="seg mini" id="tl-t-fi-type" style="flex-wrap:wrap"><button data-v="solid">One colour</button><button data-v="grad">Gradient</button></div></div>
      <div class="colrow">To <input type="color" id="tl-t-fi-c2"> <label class="chk"><input type="checkbox" id="tl-t-fi-mid"> Middle</label> <input type="color" id="tl-t-fi-c3"></div>
      <div class="srow" title="Which way the gradient runs"><span class="sl">Angle</span><input type="range" id="tl-t-fi-ang" min="0" max="360" step="1"><span class="val" id="tl-t-fi-ang-v"></span></div>
      <div class="srow"><span class="sl">Texture</span><div class="seg mini" id="tl-t-fi-tex" style="flex-wrap:wrap"><button data-v="none">None</button><button data-v="halftone">Halftone</button><button data-v="stripes">Stripes</button><button data-v="grain">Grain</button><button data-v="brush">Brush</button></div></div>
      <div class="colrow">Texture colour <input type="color" id="tl-t-fi-tc"></div>
      <div class="srow"><span class="sl">Strength</span><input type="range" id="tl-t-fi-to" min="0" max="100" step="1"><span class="val" id="tl-t-fi-to-v"></span></div><div class="srow"><span class="sl">Scale</span><input type="range" id="tl-t-fi-ts" min="0.4" max="3" step="0.05"><span class="val" id="tl-t-fi-ts-v"></span></div></div></details>
    <details class="adv"><summary>More outlines <span class="tagc hidden" id="tl-t-o2-tag">on</span></summary><div class="advbody">
      <div class="sub">Stacked outside the first outline (comic / sticker look).</div>
      <div class="bigrow vrow"><label class="switch"><input type="checkbox" id="tl-t-o2-on"><span></span></label><span><b>2nd outline</b></span></div><div class="srow"><span class="sl">Thickness</span><input type="range" id="tl-t-o2-w" min="1" max="60" step="1"><span class="val" id="tl-t-o2-w-v"></span></div><div class="colrow">Colour <input type="color" id="tl-t-o2-c"></div>
      <div class="bigrow vrow"><label class="switch"><input type="checkbox" id="tl-t-o3-on"><span></span></label><span><b>3rd outline</b></span></div><div class="srow"><span class="sl">Thickness</span><input type="range" id="tl-t-o3-w" min="1" max="60" step="1"><span class="val" id="tl-t-o3-w-v"></span></div><div class="colrow">Colour <input type="color" id="tl-t-o3-c"></div></div></details>
    <details class="adv"><summary>3D extrude <span class="tagc hidden" id="tl-t-ex-tag">on</span></summary><div class="advbody">
      <div class="bigrow vrow"><label class="switch"><input type="checkbox" id="tl-t-ex-on"><span></span></label><span><b>3D extrude</b></span></div><div class="srow"><span class="sl">Depth</span><input type="range" id="tl-t-ex-d" min="1" max="120" step="1"><span class="val" id="tl-t-ex-d-v"></span></div><div class="srow"><span class="sl">Direction</span><input type="range" id="tl-t-ex-a" min="0" max="360" step="1"><span class="val" id="tl-t-ex-a-v"></span></div><div class="colrow">Side colour <input type="color" id="tl-t-ex-c"></div><div class="srow" title="How much darker the back of the letters is"><span class="sl">Shading</span><input type="range" id="tl-t-ex-sh" min="0" max="90" step="1"><span class="val" id="tl-t-ex-sh-v"></span></div></div></details>
    <details class="adv"><summary>Curve &amp; jitter <span class="tagc hidden" id="tl-t-cv-tag">on</span></summary><div class="advbody">
      <div class="srow" title="Bend the words along an arc (minus = smile, plus = rainbow)"><span class="sl">Curve</span><input type="range" id="tl-t-cv-arc" min="-270" max="270" step="1"><span class="val" id="tl-t-cv-arc-v"></span></div><div class="srow" title="Each letter tilts, hops and sizes a little on its own (sticker style)"><span class="sl">Letter jitter</span><input type="range" id="tl-t-cv-jit" min="0" max="100" step="1"><span class="val" id="tl-t-cv-jit-v"></span></div>
      <div class="row"><button class="link" id="tl-t-cv-seed">&#8635; shuffle the jitter</button></div></div></details>
    <details class="adv"><summary>Bubble &amp; burst <span class="tagc hidden" id="tl-t-pl-tag">on</span></summary><div class="advbody">
      <div class="seg mini" id="tl-t-pl-st" style="flex-wrap:wrap"><button data-v="none">None</button><button data-v="box">Box</button><button data-v="pill">Pill</button><button data-v="tag">Slant</button><button data-v="banner">Banner</button><button data-v="burst">Burst</button><button data-v="bubble">Speech</button><button data-v="shout">Shout</button></div>
      <div class="colrow">Fill <input type="color" id="tl-t-pl-c"> Outline <input type="color" id="tl-t-pl-oc"> Shadow <input type="color" id="tl-t-pl-sc"></div>
      <div class="srow"><span class="sl">Opacity</span><input type="range" id="tl-t-pl-op" min="0" max="100" step="1"><span class="val" id="tl-t-pl-op-v"></span></div><div class="srow"><span class="sl">Outline</span><input type="range" id="tl-t-pl-ow" min="0" max="30" step="1"><span class="val" id="tl-t-pl-ow-v"></span></div><div class="srow"><span class="sl">Padding</span><input type="range" id="tl-t-pl-pad" min="0" max="240" step="1"><span class="val" id="tl-t-pl-pad-v"></span></div><div class="srow" title="A hard offset shadow, like a comic panel"><span class="sl">Comic shadow</span><input type="range" id="tl-t-pl-sh" min="0" max="60" step="1"><span class="val" id="tl-t-pl-sh-v"></span></div>
      <div class="row"><button class="link" id="tl-t-pl-seed">&#8635; shuffle the burst</button></div></div></details>
  <div class="tl-xfh">Position &middot; Scale &middot; Rotation <button class="link" data-rs="motion" title="Reset">&#8634;</button></div>
  <div id="tl-txt-xf"></div>
</div></details>
<details class="adv" id="tl-s-anim" open><summary>Animation <span class="tagc hidden" id="tl-anim-tag"></span></summary><div class="advbody" style="display:flex;flex-direction:column;gap:9px">
  <div class="seg mini tl-aslot" id="tl-aslot"><button data-s="in" class="on">In</button><button data-s="out">Out</button><button data-s="loop">Loop</button></div>
  <div class="tl-agrid" id="tl-agrid"></div>
  <div class="srow" id="tl-adur-row"><span class="sl" id="tl-adur-l">Duration</span><input type="range" id="tl-adur" min="0.1" max="2" step="0.05"><span class="val" id="tl-adur-v"></span></div>
  <div class="tl-astack" id="tl-astack"></div>
  <div class="tl-fxnote" id="tl-anote"></div>
</div></details>
<details class="adv" id="tl-s-motion" open><summary>Motion <button class="link" data-rs="motion" style="margin-left:auto">&#8634;</button></summary><div class="advbody"><div id="tl-motion-rows" style="display:flex;flex-direction:column;gap:inherit">
  ${tlRowHTML('pos')}
  <div id="tl-uni-rows">${tlRowHTML('scale')}</div>
  <div id="tl-nonuni-rows" class="hidden">${tlRowHTML('scaleH')}${tlRowHTML('scaleW')}</div>
  <div class="fxr2" id="tl-uni-row"><span></span><span></span><label class="chk"><input type="checkbox" id="tl-uniform" checked> Uniform Scale</label></div>
  ${tlRowHTML('rot')}
  <div class="fxr2" id="tl-anchor-row"><span></span><span class="fl" style="font-size:12.5px;color:var(--dim)">Anchor Point</span><div style="display:flex;gap:10px;align-items:center"><div class="tl-fxgrid9" id="tl-anchor">${Object.keys(TL_ANCH).map(a => `<button data-a="${a}">&#9679;</button>`).join('')}</div><span class="tl-fxnote">the point that sits at Position and that it scales / rotates around</span></div></div>
  <div class="row wrap" style="gap:6px" id="tl-fit-row"><button class="btn sm" id="tl-fitf">Fit to frame</button><button class="btn sm" id="tl-fillf">Fill frame</button>
    <button class="btn sm hidden" id="tl-reframe" title="Finds the subject and keyframes Position X so it stays in the 9:16 frame">&#10530; Auto Reframe</button></div>
</div></div></details>
<details class="adv" id="tl-s-feel" open><summary>Motion feel <span class="tagc hidden" id="tl-feel-tag"></span></summary><div class="advbody feelbox" id="tl-feel">
  <div class="sub">How the keyframed moves travel. The dots show the spacing: far apart = fast, bunched up = slow.</div>
  <div class="feel-grid" data-feel-grid></div>
  <div class="srow"><span class="sl">Slow part</span><div class="seg mini" data-feel-dir><button data-d="in" title="Starts slow and speeds up into the next keyframe">Start</button><button data-d="out" title="Leaves fast and lands softly">End</button><button data-d="io" title="Slow at both ends">Both</button></div></div>
  <div class="srow" data-feel-amtrow><span class="sl" data-feel-amtl>Amount</span><input type="range" data-feel-amt min="0" max="100" step="1"><span class="val" data-feel-amtv></span></div>
  <div class="srow"><span class="sl">Changes</span><div class="seg mini" id="tl-feel-scope"><button data-v="all" class="on" title="Every keyframed move on this clip">Every move</button><button data-v="here" title="Only the move under the playhead">Move at playhead</button></div></div>
</div></details>
<details class="adv" id="tl-s-opacity" open><summary>Opacity <button class="link" data-rs="opacity" style="margin-left:auto">&#8634;</button></summary><div class="advbody">
  ${tlRowHTML('opacity')}
  <div class="fxr2"><span></span><span class="fl" style="font-size:12.5px;color:var(--dim)">Blend Mode</span><select class="tl-fxsel" id="tl-blend">${TL_BLENDS.map(b => `<option value="${b[0]}">${b[1]}</option>`).join('')}</select></div>
</div></details>
<details class="adv" id="tl-s-time"><summary>Time Remapping <span class="tagc hidden" id="tl-speed-tag"></span></summary><div class="advbody">
  <div class="fxr" data-row="speed"><span></span><span class="fl">Speed</span><input type="range" id="tl-speed" min="0" max="1000" step="1"><input type="number" id="tl-speed-n" min="10" max="500" step="1"><span class="fl">%</span></div>
  <div class="presets small" id="tl-speed-pre"><button data-s="0.25">25%</button><button data-s="0.5">50%</button><button data-s="1">100%</button><button data-s="2">200%</button><button data-s="4">400%</button></div>
  <div class="tl-fxnote">0.1x to 5x. The clip keeps its first frame; its length on the timeline changes.</div>
  <div class="graphbox off darkzone" id="tl-graphbox">
    <div class="gb-head"><label class="switch"><input type="checkbox" id="tl-cg-on"><span></span></label><b>Speed graph</b><span class="spacer"></span><span class="r mult" id="tl-cg-avg"></span></div>
    <div class="sub">Drag a keyframe &middot; double-click the line = new keyframe &middot; double-click a dot = 1x &middot; right-click a dot = remove</div>
    <canvas id="tl-cg" class="cg"></canvas>
    <div class="row"><label class="chk"><input type="checkbox" id="tl-cg-ease" checked> Ease in/out</label><span class="spacer"></span>
      <div class="presets small" id="tl-cg-presets"><button data-p="flat">Flat</button><button data-p="hero">Hero</button><button data-p="bullet">Bullet</button><button data-p="flashin">Flash in</button><button data-p="flashout">Flash out</button></div></div>
    <div class="tl-fxnote" id="tl-cg-note"></div>
    <div class="lbl" style="margin-top:8px">&#9889; Velocity to the beat</div>
    <div class="row" style="gap:6px;flex-wrap:wrap"><select class="seqsel" id="tl-vel-style" style="flex:1;min-width:110px" title="Draws a velocity curve on this clip from the beat markers it covers"></select>
      <select class="seqsel" id="tl-vel-every" title="How often it slams"><option value="1">every beat</option><option value="2">every 2nd</option><option value="4">every 4th</option></select></div>
    <div class="srow"><span class="sl" style="min-width:64px">Strength</span><input type="range" id="tl-vel-depth" min="0" max="1" step="0.05" value="0.6"><button class="btn mini" id="tl-vel-go" title="Write it as this clip's speed graph">Apply</button></div>
    <div class="tl-fxnote">Uses the beat markers under the clip (put them there with <b>Beat markers</b> or <b>Tap to Sync</b>). The clip uses the same amount of footage; you can still drag the curve after.</div>
  </div>
  <label class="chk" title="Slow parts get new in-between frames built along the motion in the export (Twixtor-style). Off = frames repeat."><input type="checkbox" id="tl-flow" checked> Optical-flow slow motion (export)</label>
</div></details>
<details class="adv" id="tl-s-bgr"><summary>Background Removal <span class="tagc hidden" id="tl-bgr-tag">on</span></summary><div class="advbody">
  ${bgrBoxHTML('tl')}
</div></details>
<details class="adv" id="tl-s-color"><summary>Color <span class="tagc hidden" id="tl-col-tag">on</span> <button class="link" data-rs="color" style="margin-left:auto">&#8634;</button></summary><div class="advbody" style="display:flex;flex-direction:column;gap:8px">
  <div class="gr-sec"><div class="row"><b>Color Match</b><span class="spacer"></span><button class="btn sm" id="tl-match-btn">Match to Reference&hellip;</button><button class="link hidden" id="tl-match-clear">remove</button></div>
    <div class="srow"><span class="sl">Strength</span><input type="range" id="tl-match-strength" min="0" max="100" value="42" step="1"><span class="val" id="tl-match-strength-v">42%</span></div>
    <input type="file" id="tl-match-file" accept="image/png,image/jpeg,image/webp" hidden>
    <div class="tl-fxnote" id="tl-match-note">Choose a still reference, such as a PNG snapshot of the GMod background. The selected clip's visible pixels are matched; transparent pixels are ignored.</div></div>
  <div class="tl-wheels">${['lift', 'gamma', 'gain'].map(w => `<div class="tl-wheel"><b>${{ lift: 'Shadows', gamma: 'Midtones', gain: 'Highlights' }[w]}</b><span>${{ lift: 'Lift', gamma: 'Gamma', gain: 'Gain' }[w]}</span>
    <canvas data-wheel="${w}" width="192" height="192"></canvas><input type="range" data-wl="${w}" min="-100" max="100" step="1" title="Brightness of this range"><span data-wv="${w}"></span></div>`).join('')}</div>
  <div class="sub">Drag a wheel's dot to tint that range; the slider under it brightens / darkens it. Double-click a wheel to reset it.</div>
  <div class="row" style="gap:6px"><button class="btn sm" id="tl-lut-btn">&#127912; Import LUT (.cube)&hellip;</button><span class="sub" id="tl-lut-name"></span><button class="link hidden" id="tl-lut-clear">&#10005; remove</button></div>
  <input type="file" id="tl-lut-file" accept=".cube" hidden>
</div></details>
<details class="adv" id="tl-s-audio" open><summary>Audio <span class="tagc hidden" id="tl-mute-tag">muted</span> <button class="link" data-rs="audio" style="margin-left:auto">&#8634;</button></summary><div class="advbody">
  <div class="fxr2"><span></span><span></span><label class="chk"><input type="checkbox" id="tl-mute"> &#128263; Mute this clip</label></div>
  ${tlRowHTML('volume')}
  ${tlSlider('fadeIn', 'Fade In (s)', 0, 10, 0.05)}${tlSlider('fadeOut', 'Fade Out (s)', 0, 10, 0.05)}
  <div class="fxr"><span></span><span class="fl">Channels</span><select id="tl-chan" title="Mono: both sides mixed into one. Left Only / Right Only: that side on both speakers.">${TL_CHANS.map(o => `<option value="${o[0]}">${o[1]}</option>`).join('')}</select><span></span><span></span></div>
  ${tlSlider('pan', 'Pan (L &minus;100 &middot; R +100)', -100, 100, 1)}
  <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn sm" id="tl-norm" title="Measures how loud this clip is and sets its gain so it sits at -14 LUFS (the loudness of YouTube / Spotify)">&#9878; Normalize to &minus;14 LUFS</button><span class="sub" id="tl-gain-tag"></span><button class="link hidden" id="tl-gain-rs">remove</button></div>
  <div class="row hidden" id="tl-ab-row"><button class="btn sm" id="tl-autobeats">&#9835; Auto-detect beats &rarr; markers</button><span class="sub">reads this clip's waveform, like Beat Sync</span></div>
  <div class="tl-fxnote">Or drag the little white dots at the clip's top corners on the timeline.</div>
</div></details>
<details class="adv" id="tl-s-aufx"><summary>Audio Effects <span class="tagc hidden" id="tl-aufx-tag">on</span> <button class="link" data-rs="afx" style="margin-left:auto">&#8634;</button></summary><div class="advbody">
  <div class="tl-afx-h">EQ</div>
  ${tlSlider('ax.hp', 'High-pass (Hz)', 0, 2000, 5)}${tlSlider('ax.lp', 'Low-pass (Hz)', 300, 20000, 50)}
  <div class="tl-fxnote">High-pass cuts everything below its frequency (rumble, wind); 0 = off. Low-pass cuts everything above it (hiss, a muffled "next room" sound); 20000 = off.</div>
  <div class="tl-afx-h"><label class="chk"><input type="checkbox" id="tl-ax-c"> Compressor</label></div>
  <div id="tl-ax-crows">${tlSlider('ax.cThr', 'Threshold (dB)', -60, 0, 0.5)}${tlSlider('ax.cRat', 'Ratio (:1)', 1, 20, 0.1)}${tlSlider('ax.cAtt', 'Attack (ms)', 1, 200, 1)}${tlSlider('ax.cRel', 'Release (ms)', 20, 2000, 10)}</div>
  <div class="tl-afx-h"><label class="chk"><input type="checkbox" id="tl-ax-r"> Reverb</label></div>
  <div id="tl-ax-rrows">${tlSlider('ax.rRoom', 'Room size', 0, 100, 1)}${tlSlider('ax.rDec', 'Decay', 0, 100, 1)}</div>
  <div class="tl-fxnote">You hear these in the preview while it plays; the export uses the same settings.</div>
</div></details>
<details class="adv" id="tl-s-crop"><summary>Crop <span class="tagc hidden" id="tl-crop-tag">on</span> <button class="link" data-rs="crop" style="margin-left:auto">&#8634;</button></summary><div class="advbody">
  ${tlSlider('crop.l', 'Left', 0, 100, 0.1)}${tlSlider('crop.r', 'Right', 0, 100, 0.1)}${tlSlider('crop.t', 'Top', 0, 100, 0.1)}${tlSlider('crop.b', 'Bottom', 0, 100, 0.1)}
  <div class="tl-fxnote">Cuts the edges away (%). The picture keeps its size and place.</div>
</div></details>
<details class="adv" id="tl-s-style"><summary>Clip Style (outline, corners, shadow) <span class="tagc hidden" id="tl-style-tag">on</span> <button class="link" data-rs="style" style="margin-left:auto">&#8634;</button></summary><div class="advbody">
  <div class="presets small" id="tl-st-pre"><button data-p="webcam" title="White outline, rounded corners, soft shadow: a face-cam box">Webcam frame</button><button data-p="shadow">Soft shadow</button><button data-p="glow">Glow</button><button data-p="sticker" title="White outline with a hard shadow">Sticker</button><button data-p="round" title="Fully rounded: a square clip becomes a circle">Circle</button></div>
  <div class="lbl">Outline</div>${tlSlider('st.ow', 'Size', 0, 25, 0.1)}${tlSlider('st.oo', 'Opacity', 0, 100, 1)}
  <div class="fxr"><span></span><span class="fl">Colour</span><input type="color" id="tl-st-oc" data-stc="oc" value="#ffffff"><span></span><span></span></div>
  <div class="lbl">Corners</div>${tlSlider('st.rad', 'Roundness', 0, 50, 0.5)}
  <div class="lbl">Drop shadow / glow</div>${tlSlider('st.so', 'Opacity', 0, 100, 1)}${tlSlider('st.sd', 'Distance', 0, 200, 1)}${tlSlider('st.sa', 'Angle', 0, 360, 1)}${tlSlider('st.sb', 'Softness', 0, 120, 1)}
  <div class="fxr"><span></span><span class="fl">Colour</span><input type="color" id="tl-st-sc" data-stc="sc" value="#000000"><span></span><span></span></div>
  <div class="tl-fxnote">Outline and corners are measured against the picture (so they grow and shrink with the clip) and follow the Crop. The shadow follows the clip's real shape: a rectangle, a circle, or a cut-out person when Background Removal is on. Distance 0 + a colour = glow.</div>
</div></details>
<details class="adv" id="tl-s-fx"><summary>Adjust (blur, hue, saturation, brightness) <span class="tagc hidden" id="tl-fx-tag">on</span> <button class="link" data-rs="fx" style="margin-left:auto">&#8634;</button></summary><div class="advbody">
  <div class="lbl">Gaussian Blur</div>${tlSlider('blur', 'Blurriness', 0, 100, 0.5)}
  <div class="lbl">Color</div>${tlSlider('hue', 'Hue', -180, 180, 1)}${tlSlider('sat', 'Saturation', -100, 100, 1)}${tlSlider('bri', 'Brightness', -100, 100, 1)}
</div></details>
</div>`;
const tlFxBody = $('#tl-fxbody');
const AX0 = () => ({ hp: 0, lp: 20000, cOn: false, cThr: -18, cRat: 4, cAtt: 10, cRel: 200, rOn: false, rRoom: 40, rDec: 40 }), AX_LIM = { hp: [0, 2000], lp: [300, 20000], cThr: [-60, 0], cRat: [1, 20], cAtt: [1, 200], cRel: [20, 2000], rRoom: [0, 100], rDec: [0, 100] };
const tlAx = c => Object.assign(AX0(), c.p.ax || {}), tlAxOn = c => { const a = tlAx(c); return a.hp >= 20 || a.lp < 19990 || a.cOn || a.rOn; };
const AFX_TAPS = [1, 1.53, 2.11, 2.87, 3.71, 4.63], afxTaps = (room, dec) => AFX_TAPS.map((k, i) => [(15 + room * 0.85) * k, (0.12 + 0.5 * dec / 100) * Math.pow(0.80, i)]);
const tlGetPath = (c, k, kk) => { const [a, b] = k.split('.'); return a === 'ax' ? tlAx(c)[b] : b == null ? c.p[a] : c.p[a][b]; };

/* ---- Motion feel picker (one component, used wherever moves are tuned): tiles that play their feel as a dot, no graphs */
var FEEL_UI = [['linear', 'Linear', 'Same speed the whole way'], ['smooth', 'Smooth', 'A gentle ease'], ['glide', 'Glide', 'Soft and floaty'],
  ['snappy', 'Snappy', 'Quick, then settles'], ['whip', 'Whip', 'Velocity: rockets off and brakes hard'], ['overshoot', 'Overshoot', 'Flies past the mark and springs back'],
  ['elastic', 'Elastic', 'Wobbles before it settles'], ['bounce', 'Bounce', 'Drops and bounces to rest'], ['flow', 'Flow', 'Velocity edit: fast, slow in the middle, fast again']];
var FEEL_AMT = { whip: 'Sharpness', overshoot: 'Overshoot', elastic: 'Wobble', flow: 'Slow-down' };
function feelPickerInit(box, onPick) {
  box.querySelector('[data-feel-grid]').innerHTML = FEEL_UI.map(([f, n, tip]) => `<button class="feel-tile" data-f="${f}" title="${tip}"><canvas width="150" height="30"></canvas><span>${n}</span></button>`).join('');
  box._feel = { f: 'smooth', d: 'io', a: 50 };
  box.querySelector('[data-feel-grid]').addEventListener('click', e => { const b = e.target.closest('.feel-tile'); if (!b) return; box._feel.f = b.dataset.f; feelPickerPaint(box); onPick(box._feel, 'f'); });
  box.querySelector('[data-feel-dir]').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; box._feel.d = b.dataset.d; feelPickerPaint(box); onPick(box._feel, 'd'); });
  const am = box.querySelector('[data-feel-amt]');
  am.addEventListener('input', () => { box._feel.a = +am.value; feelPickerPaint(box); onPick(box._feel, 'a'); });
  FEEL_BOXES.push(box); feelAnim();
}
function feelPickerPaint(box) {
  const F = box._feel; box.querySelectorAll('.feel-tile').forEach(b => b.classList.toggle('on', b.dataset.f === F.f));
  box.querySelectorAll('[data-feel-dir] button').forEach(b => b.classList.toggle('on', b.dataset.d === F.d));
  const noDir = F.f === 'linear' || F.f === 'flow'; box.querySelector('[data-feel-dir]').style.opacity = noDir ? 0.45 : 1;
  const al = FEEL_AMT[F.f]; box.querySelector('[data-feel-amtrow]').classList.toggle('hidden', !al);
  if (al) { box.querySelector('[data-feel-amtl]').textContent = al; const am = box.querySelector('[data-feel-amt]'); if (document.activeElement !== am) am.value = F.a; box.querySelector('[data-feel-amtv]').textContent = Math.round(F.a); }
}
var FEEL_BOXES = [], feelRaf = 0;
function feelAnim() {
  if (feelRaf) return;
  const tick = now => {
    feelRaf = 0; let any = false;
    for (const box of FEEL_BOXES) { if (!box.offsetParent) continue; any = true; const F = box._feel, d = F.d;
      box.querySelectorAll('.feel-tile').forEach(b => {
        const cv = b.querySelector('canvas'), x = cv.getContext('2d'), W = cv.width, H = cv.height, f = b.dataset.f, a = f === F.f ? F.a : 50;
        const L = 14, R = W - 14, cy = H / 2, P = (now / 1000) % 1.6, q = Math.min(1, P / 1.15);
        x.clearRect(0, 0, W, H); x.strokeStyle = 'rgba(255,255,255,0.14)'; x.lineWidth = 2; x.beginPath(); x.moveTo(L, cy); x.lineTo(R, cy); x.stroke();
        x.fillStyle = 'rgba(255,255,255,0.35)'; x.fillRect(R - 1, cy - 8, 2, 16);
        for (let i = 0; i <= 12; i++) { const v = feelCurve(f, d, a, i / 12); x.fillStyle = 'rgba(126,240,200,0.35)'; x.beginPath(); x.arc(L + (R - L) * v, cy, 2, 0, 7); x.fill(); }
        const v = feelCurve(f, d, a, q); x.fillStyle = f === F.f ? '#7ef0c8' : '#e8edf5'; x.beginPath(); x.arc(L + (R - L) * v, cy, 5, 0, 7); x.fill();
      }); }
    if (any) feelRaf = requestAnimationFrame(tick); else setTimeout(() => { if (!feelRaf) feelRaf = requestAnimationFrame(tick); }, 500);
  };
  feelRaf = requestAnimationFrame(tick);
}
/* Timeline: the feel of a clip's keyframed moves (stored on the keyframe a move leaves: c.ke[prop][k] = 'feel:dir:amount') */
var TL_FEEL_PROPS = ['pos', 'scale', 'scaleW', 'scaleH', 'rot', 'opacity'];
function tlFeelMoves(c, here) {
  const out = [], k = tlLocal(c);
  for (const pr of TL_FEEL_PROPS) { const ks = c.kf[pr]; if (!ks || ks.length < 2) continue;
    for (let i = 0; i < ks.length - 1; i++) { const k0 = ks[i][0], k1 = ks[i + 1][0]; if (!here || (k >= k0 && k < k1) || (k === k1 && i === ks.length - 2)) out.push([pr, k0, k1]); } }
  return out;
}
function tlFeelOf(c) { const mv = tlFeelMoves(c, true)[0] || tlFeelMoves(c, false)[0]; if (!mv) return null;
  const m = tlKfEase(c, mv[0], mv[1], mv[2]); if (Array.isArray(m)) return { f: m[0], d: m[1], a: m[2] };
  return m === 'lin' ? { f: 'linear', d: 'io', a: 50 } : { f: 'smooth', d: m === 'io' ? 'io' : m === 'out' ? 'in' : 'out', a: 50 }; }
var TL_FEEL_SCOPE = 'all';
function tlPaintFeel(c) {
  const sec = $('#tl-s-feel'), has = !!c && tlFeelMoves(c, false).length > 0;
  sec.classList.toggle('hidden', !has); if (!has) return;
  const box = $('#tl-feel'), F = tlFeelOf(c); if (F && document.activeElement !== box.querySelector('[data-feel-amt]')) box._feel = { ...F };
  feelPickerPaint(box); const n = FEEL_UI.find(x => x[0] === box._feel.f); $('#tl-feel-tag').textContent = n ? n[1] : ''; $('#tl-feel-tag').classList.remove('hidden');
}
feelPickerInit($('#tl-feel'), (F, what) => {
  const c = tlSelClip(); if (!c) return; const mv = tlFeelMoves(c, TL_FEEL_SCOPE === 'here'); if (!mv.length) { tlMsg('Put the playhead inside a keyframed move first.'); return; }
  if (what !== 'a' || !tlFeelPushed) { tlPush(); tlFeelPushed = what === 'a'; }
  c.ke = c.ke || {}; const code = `${F.f}:${F.d}:${Math.round(F.a)}`;
  for (const [pr, k0] of mv) { c.ke[pr] = { ...(c.ke[pr] || {}) }; c.ke[pr][k0] = code; }
  tlChanged();
});
var tlFeelPushed = false; $('#tl-feel').querySelector('[data-feel-amt]').addEventListener('change', () => { tlFeelPushed = false; });
$('#tl-feel-scope').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; TL_FEEL_SCOPE = b.dataset.v; $('#tl-feel-scope').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); });

/* Timeline Depth: the CapCut way, done in one click - the shot under the text is copied onto a track ABOVE the text with its
   background removed, so the subject sits in front of the words and everything else stays behind them */
function tlTextBehind(c) {
  const vi = r => +r.slice(1), tn = vi(c.track), c0 = c.start, c1 = c.start + c.dur;
  const base = TL.clips.filter(b => b !== c && !b.text && !b.adj && !b.audioOnly && b.track[0] === 'V' && vi(b.track) < tn && b.start < c1 && b.start + b.dur > c0
    && ['video', 'photo', 'gif'].includes((tlMediaOf(b) || {}).kind)).sort((a, b) => vi(b.track) - vi(a.track) || (Math.min(c1, b.start + b.dur) - Math.max(c0, b.start)) - (Math.min(c1, a.start + a.dur) - Math.max(c0, a.start)))[0];
  if (!base) return 'Put a video or picture on a track UNDER this text first.';
  const free = (tr, a, b) => !TL.clips.some(x => x.track === tr && x.start < b && x.start + x.dur > a);
  tlPush();
  let tr = tlVRows().filter(r => vi(r) > tn).sort((a, b) => vi(a) - vi(b)).find(r => free(r, base.start, base.start + base.dur));
  if (!tr) { const nv = tlVRows().length, na = tlARows().length; tlSetRows(nv + 1, na); tr = 'V' + (nv + 1); }
  const cp = JSON.parse(JSON.stringify(base)); cp.id = 'c' + (++TL.seq); cp.track = tr; cp.depthOf = base.id;
  cp.p.bgr = Object.assign(BGR0(), base.p.bgr || {}, { on: true, bg: 'transparent' }); cp.p.volume = 0; cp.p.mute = true;
  TL.clips.push(cp); const m = tlMediaOf(cp); if (m) bgrEnsure(m, cp.p.bgr);
  TL.sel = c.id; tlChanged();
  return `Done: a cut-out copy of "${(m && m.name) || 'the shot'}" is on ${tr}, above the text (it finds the subject the first time).`;
}
$('#tl-t-behind').onclick = () => { const c = tlSelClip(); if (!c || !c.text) return; $('#tl-t-behind-st').textContent = tlTextBehind(c); };
function tlPaintFx() {
  if (window.vxBoot && VX.ctx === 'tl' && TL.rtab === 'voice' && !(document.activeElement && document.activeElement.closest && document.activeElement.closest('#vo-ctxlist'))) vxPaintCtx();
  const c = tlSelClip(), on = !!c;
  $('#tl-fx-none').classList.toggle('hidden', on); $('#tl-fx-on').classList.toggle('hidden', !on);
  if (!c) { $('#tl-fx-clip').textContent = 'no clip selected'; tlPaintLib(); return; }
  tlPaintFeel(c);
  const m = tlMediaOf(c), k = tlLocal(c), vis = !c.audioOnly, aud = (m.audio || m.kind === 'audio'), isTx = m.kind === 'text';
  $('#tl-fx-clip').textContent = `${isTx ? 'Text: ' : ''}${m.name} · ${c.track} · ${tlTC(c.start)}`; tlPaintAfx(c);
  const rows = $('#tl-motion-rows'), home = isTx ? $('#tl-txt-xf') : $('#tl-s-motion .advbody');
  if (rows.parentNode !== home) home.appendChild(rows);
  $('#tl-s-text').classList.toggle('hidden', !isTx); $('#tl-s-anim').classList.toggle('hidden', !isTx);
  $('#tl-uni-row').classList.toggle('hidden', isTx); $('#tl-anchor-row').classList.toggle('hidden', isTx); $('#tl-fit-row').classList.toggle('hidden', isTx);
  $('#tl-s-motion').classList.toggle('hidden', !vis || isTx); $('#tl-s-opacity').classList.toggle('hidden', !vis);
  $('#tl-s-crop').classList.toggle('hidden', !vis || isTx); $('#tl-s-fx').classList.toggle('hidden', !vis || isTx);
  $('#tl-s-audio').classList.toggle('hidden', !aud); $('#tl-s-aufx').classList.toggle('hidden', !aud);
  if (aud) { const a = tlAx(c); $('#tl-aufx-tag').classList.toggle('hidden', !tlAxOn(c)); $('#tl-ax-c').checked = a.cOn; $('#tl-ax-r').checked = a.rOn; $('#tl-ax-crows').classList.toggle('off', !a.cOn); $('#tl-ax-rrows').classList.toggle('off', !a.rOn); }
  $('#tl-s-time').classList.toggle('hidden', m.kind === 'photo' || isTx);
  if (isTx) tlPaintText(c);
  $('#tl-pre-row').classList.toggle('hidden', !tlFxOk(c));
  { const has = !!(c.tr && tlTrOk(c.tr.t)); $('#tl-tr-box').classList.toggle('hidden', !has);
    if (has) { const w = tlTrOf(c), sel = $('#tl-tr-type'), P = trParse(c.tr.t); if (!sel.options.length) sel.innerHTML = TL_TR_LIST.map(k => `<option value="${k}">${tlTrName(k)}</option>`).join('');
      if (document.activeElement !== sel) sel.value = P.shape || P.cam ? P.base : c.tr.t;
      $('#tl-tr-pl').classList.toggle('hidden', !(P.cam || P.shape)); $('#tl-tr-p').checked = P.punch; $('#tl-tr-zl').classList.toggle('hidden', !P.shape); $('#tl-tr-z').checked = P.zoom; if (document.activeElement !== $('#tl-tr-n')) $('#tl-tr-n').value = c.tr.n;
      winOptsPaint('tl-tr', c.tr.win, c.tr.t === 'xwin'); $('#tl-tr-crow').classList.toggle('hidden', c.tr.t !== 'xred'); if (document.activeElement !== $('#tl-tr-c')) $('#tl-tr-c').value = c.tr.col || TRX_RED; $('#tl-tr-cv').textContent = (c.tr.col || TRX_RED).toUpperCase();
      $('#tl-tr-erow').classList.toggle('hidden', !TR3_MG.includes(c.tr.t)); if (document.activeElement !== $('#tl-tr-e')) $('#tl-tr-e').value = c.tr.e || 0; $('#tl-tr-ev').textContent = Math.round(c.tr.e || 0) + '%';
      $('#tl-tr-nv').textContent = `${w ? w.n : c.tr.n} frames \u00b7 ${((w ? w.n : c.tr.n) / FPS).toFixed(2)}s`;
      $('#tl-tr-n').closest('.srow').classList.toggle('hidden', !!c.adj);
      if (c.adj) $('#tl-tr-nv').textContent = '';
      $('#tl-tr-note').textContent = c.adj ? `On this Adjustment Layer: everything under it moves. The cut point is the middle of the layer (${tlTC(c.start + Math.floor(c.dur / 2))}); trim the layer to make the move longer or shorter.` : w ? (d => d.charAt(0).toUpperCase() + d.slice(1))(tlTrDesc(c.tr.t)) + (tlTrCam(c.tr.t) ? '. A hard cut on the cut point: the first half moves the old clip, the second half the new one.' : '. It plays over the cut: half before it, half after.') : 'Waiting: it needs a clip right before this one on the same track, touching it (no gap).'; } }
  { const isAdj = !!c.adj; for (const id of ['tl-s-crop', 'tl-s-time']) if (isAdj) $('#' + id).classList.add('hidden');
    if (isAdj) { $('#tl-uni-row').classList.add('hidden'); $('#tl-anchor-row').classList.add('hidden'); $('#tl-fit-row').classList.add('hidden'); }
    $('#tl-adj-note').classList.toggle('hidden', !isAdj); }
  $('#tl-mute').checked = !!c.p.mute; $('#tl-mute-tag').classList.toggle('hidden', !c.p.mute);
  const vidLike = !isTx && vis && (m.kind === 'video' || m.kind === 'gif' || m.kind === 'photo');
  $('#tl-s-bgr').classList.toggle('hidden', !vidLike); $('#tl-s-color').classList.toggle('hidden', !vis || isTx);
  if (vidLike) bgrPaint('tl', c.p.bgr || BGR0(), m);
  if (vis && !isTx) tlPaintColor(c);
  $('#tl-ab-row').classList.toggle('hidden', !aud);
  $('#tl-reframe').classList.toggle('hidden', !(TL.orient === 'portrait' && m.kind === 'video' && m.w > m.h));
  tlFxBody.querySelectorAll('.fxr[data-row="volume"] input, .fxr[data-row="fadeIn"] input, .fxr[data-row="fadeOut"] input').forEach(el => { el.disabled = !!c.p.mute; });
  $('#tl-uni-rows').classList.toggle('hidden', !c.p.uniform); $('#tl-nonuni-rows').classList.toggle('hidden', c.p.uniform);
  $('#tl-uniform').checked = c.p.uniform;
  for (const prop of Object.keys(TL_FX_ROWS)) {
    const row = tlFxBody.querySelector(`.fxr[data-row="${prop}"]`); if (!row) continue;
    const anim = tlAnimated(c, prop), v = tlVal(c, prop, k);
    row.classList.toggle('anim', anim); row.querySelector('.sw').classList.toggle('on', anim);
    const has = anim && c.kf[prop].some(e => e[0] === k); row.querySelector('.kt').classList.toggle('on', has);
    { const md = has && ((c.ke || {})[prop] || {})[k]; const kt = row.querySelector('.kt'); kt.classList.toggle('eased', !!md); kt.title = has ? `Keyframe${md ? ' \u00b7 ' + { in: 'Ease In', out: 'Ease Out', io: 'Ease In-Out' }[md] : ''} \u00b7 click: remove \u00b7 right-click: easing` : 'Add / remove a keyframe here \u00b7 right-click a keyframe for easing'; }
    const vals = prop === 'pos' ? { 'pos.0': v[0], 'pos.1': v[1] } : { [prop]: v };
    for (const key in vals) {
      const sl = row.querySelector(`[data-k="${key}"]`), nm = row.querySelector(`[data-n="${key}"]`);
      if (sl && document.activeElement !== sl) sl.value = vals[key];
      if (nm && document.activeElement !== nm) nm.value = Math.round(vals[key] * 10) / 10;
    }
  }
  if (!c.p.st) c.p.st = TL_ST0(); else if (c.p.st.oo == null) c.p.st.oo = 100;
  $('#tl-s-style').classList.toggle('hidden', !vis || isTx || !!c.adj); $('#tl-style-tag').classList.toggle('hidden', !(c.p.st.ow > 0 || c.p.st.rad > 0 || c.p.st.so > 0));
  if (document.activeElement !== $('#tl-st-oc')) $('#tl-st-oc').value = c.p.st.oc; if (document.activeElement !== $('#tl-st-sc')) $('#tl-st-sc').value = c.p.st.sc;
  if (document.activeElement !== $('#tl-chan')) $('#tl-chan').value = c.p.chan || 'stereo';
  $('#tl-gain-tag').textContent = c.p.gain ? `gain ${c.p.gain > 0 ? '+' : ''}${(+c.p.gain).toFixed(1)} dB` : ''; $('#tl-gain-rs').classList.toggle('hidden', !c.p.gain);
  for (const key of ['ax.hp', 'ax.lp', 'ax.cThr', 'ax.cRat', 'ax.cAtt', 'ax.cRel', 'ax.rRoom', 'ax.rDec', 'crop.l', 'crop.r', 'crop.t', 'crop.b', 'blur', 'hue', 'sat', 'bri', 'fadeIn', 'fadeOut', 'pan', 'st.ow', 'st.oo', 'st.rad', 'st.so', 'st.sd', 'st.sa', 'st.sb']) {
    const v = tlGetPath(c, key) || 0, sl = tlFxBody.querySelector(`[data-k="${key}"]`), nm = tlFxBody.querySelector(`[data-n="${key}"]`);
    if (document.activeElement !== sl) sl.value = v; if (document.activeElement !== nm) nm.value = Math.round(v * 10) / 10;
  }
  $('#tl-anchor').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.a === c.p.anchor));
  $('#tl-blend').value = c.p.blend;
  const sp = $('#tl-speed'); if (document.activeElement !== sp) sp.value = Math.round(Math.log(c.speed / 0.1) / Math.log(50) * 1000);
  if (document.activeElement !== $('#tl-speed-n')) $('#tl-speed-n').value = Math.round(c.speed * 100);
  $('#tl-speed-tag').textContent = Math.round(c.speed * 100) + '%'; $('#tl-speed-tag').classList.toggle('hidden', c.speed === 1);
  $('#tl-crop-tag').classList.toggle('hidden', !(c.p.crop.l || c.p.crop.r || c.p.crop.t || c.p.crop.b));
  $('#tl-fx-tag').classList.toggle('hidden', !(c.p.blur || c.p.hue || c.p.sat || c.p.bri));
  $('#tl-speed-pre').querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.s === c.speed)); tlPaintGraph();
}
tlFxBody.addEventListener('contextmenu', e => { const kt = e.target.closest('[data-kt]'), c = tlSelClip(); if (!kt || !c) return; e.preventDefault(); tlKfMenu(c, kt.dataset.kt, e.clientX, e.clientY); });
tlFxBody.addEventListener('change', e => { const c = tlSelClip(), k = e.target.id === 'tl-ax-c' ? 'cOn' : e.target.id === 'tl-ax-r' ? 'rOn' : null; if (!c || !k) return;
  tlPush(); c.p.ax = { ...tlAx(c), [k]: e.target.checked }; tlChanged(); tlPaintFx(); });
let tlFxPushed = false;
tlFxBody.addEventListener('pointerdown', e => { if (e.target.matches('input')) { tlPush(); tlFxPushed = true; } });
tlFxBody.addEventListener('focusin', e => { if (e.target.matches('input[type=number]') && !tlFxPushed) { tlPush(); tlFxPushed = true; } });
tlFxBody.addEventListener('change', () => { tlFxPushed = false; });
tlFxBody.addEventListener('input', e => {
  const c = tlSelClip(), el = e.target; if (!c) return;
  if (el.dataset.stc) { c.p.st = { ...(c.p.st || TL_ST0()), [el.dataset.stc]: el.value }; TL.dirtyTL = true; return; }
  const key = el.dataset.k || el.dataset.n; if (!key || el.value === '' || isNaN(+el.value)) return;
  let v = +el.value;
  const [a, b] = key.split('.');
  if (a === 'pos') { const cur = tlVal(c, 'pos', tlLocal(c)).slice(); cur[+b] = v; tlSet(c, 'pos', cur); }
  else if (TL_FX_ROWS[a]) { const r = TL_FX_ROWS[a]; v = clamp(v, r.nmin != null ? r.nmin : r.min, r.nmax || r.max); tlSet(c, a, v); }
  else if (a === 'crop') { c.p.crop[b] = clamp(v, 0, 99); const o = { l: 'r', r: 'l', t: 'b', b: 't' }[b]; if (c.p.crop[b] + c.p.crop[o] > 98) c.p.crop[b] = 98 - c.p.crop[o]; }
  else if (a === 'st') { const lim = { ow: 25, oo: 100, rad: 50, so: 100, sd: 400, sa: 360, sb: 200 }[b]; c.p.st = { ...(c.p.st || TL_ST0()), [b]: clamp(v, 0, lim) };
    if (b !== 'so' && b !== 'ow' && b !== 'rad' && !(c.p.st.so > 0)) c.p.st.so = 55; }             // (touching a shadow slider switches the shadow on)
  else if (a === 'blur') c.p.blur = clamp(v, 0, 300); else if (a === 'hue') c.p.hue = clamp(v, -180, 180);
  else if (a === 'sat') c.p.sat = clamp(v, -100, 100); else if (a === 'bri') c.p.bri = clamp(v, -100, 100);
  else if (a === 'fadeIn' || a === 'fadeOut') c.p[a] = clamp(v, 0, Math.max(0, c.dur / FPS - (c.p[a === 'fadeIn' ? 'fadeOut' : 'fadeIn'] || 0)));
  else if (a === 'pan') c.p.pan = clamp(Math.round(v), -100, 100);
  else if (a === 'ax' && AX_LIM[b]) { c.p.ax = { ...tlAx(c), [b]: clamp(v, AX_LIM[b][0], AX_LIM[b][1]) }; if (b[0] === 'c') c.p.ax.cOn = true; if (b[0] === 'r') c.p.ax.rOn = true; }      // (touching a slider switches its effect on)
  TL.dirtyTL = true; tlPaintFx();
});
tlFxBody.addEventListener('click', e => {
  const c = tlSelClip(); if (!c) return;
  const sw = e.target.closest('[data-sw]'), kt = e.target.closest('[data-kt]'), kp = e.target.closest('[data-kp]'), kn = e.target.closest('[data-kn]'), rs = e.target.closest('[data-rs]');
  if (sw && !sw.classList.contains('na')) {
    tlPush(); tlStopwatch(c, sw.dataset.sw);
    if (tlFrame() < c.start || tlFrame() >= c.start + c.dur) tlMsg('Keyframe added at the clip edge (the playhead is outside this clip).');
    tlChanged(); return;
  }
  if (kt) { const p = kt.dataset.kt, k = tlLocal(c), ks = c.kf[p]; if (!ks) return; tlPush();
    const i = ks.findIndex(x => x[0] === k);
    if (i >= 0) { if (ks.length > 1) ks.splice(i, 1); else { c.p[p] = ks[0][1]; delete c.kf[p]; } }
    else { ks.push([k, JSON.parse(JSON.stringify(tlVal(c, p, k)))]); ks.sort((a, b) => a[0] - b[0]); }
    tlChanged(); return; }
  if (kp || kn) { const p = (kp || kn).dataset.kp || (kn || kp).dataset.kn, k = tlFrame() - c.start, ks = c.kf[p] || [];
    const t = kp ? [...ks].reverse().find(x => x[0] < k) : ks.find(x => x[0] > k); if (t) { if (TL.playing) tlPause(); tlSeekF(c.start + t[0]); } return; }
  if (rs) { e.preventDefault(); tlPush(); const d = tlDefaults(tlMediaOf(c));
    if (rs.dataset.rs === 'motion') { for (const p of ['pos', 'scale', 'scaleW', 'scaleH', 'rot']) { delete c.kf[p]; c.p[p] = d[p]; } c.p.anchor = 'mc'; c.p.uniform = true; }
    if (rs.dataset.rs === 'opacity') { delete c.kf.opacity; c.p.opacity = 100; c.p.blend = 'normal'; }
    if (rs.dataset.rs === 'color') { c.p.grade = null; }
    if (rs.dataset.rs === 'audio') { delete c.kf.volume; c.p.volume = 100; c.p.fadeIn = 0; c.p.fadeOut = 0; c.p.mute = false; c.p.chan = 'stereo'; c.p.pan = 0; c.p.gain = 0; delete c.xfi; delete c.xfo; }
    if (rs.dataset.rs === 'crop') c.p.crop = { l: 0, r: 0, t: 0, b: 0 };
    if (rs.dataset.rs === 'afx') delete c.p.ax;
    if (rs.dataset.rs === 'fx') Object.assign(c.p, { blur: 0, hue: 0, sat: 0, bri: 0 });
    if (rs.dataset.rs === 'style') c.p.st = TL_ST0();
    tlChanged(); return; }
});
$('#tl-st-pre').addEventListener('click', e => { const b = e.target.closest('button'), c = tlSelClip(); if (!b || !c) return; e.stopPropagation();
  tlPush(); c.p.st = { ...TL_ST0(), ...TL_ST_PRE[b.dataset.p] }; tlChanged(); });
$('#tl-uniform').addEventListener('change', e => { const c = tlSelClip(); if (!c) return; tlPush();
  const k = tlLocal(c), on = e.target.checked;
  if (on) { c.p.scale = tlVal(c, 'scaleW', k); delete c.kf.scaleW; delete c.kf.scaleH; }
  else { c.p.scaleW = c.p.scaleH = tlVal(c, 'scale', k); if (c.kf.scale) { c.kf.scaleW = JSON.parse(JSON.stringify(c.kf.scale)); c.kf.scaleH = JSON.parse(JSON.stringify(c.kf.scale)); delete c.kf.scale; } }
  c.p.uniform = on; tlChanged(); });
$('#tl-anchor').onclick = e => { const b = e.target.closest('button'), c = tlSelClip(); if (!b || !c) return; tlPush();
  // Premiere keeps the picture still when you move the anchor: Position follows the new anchor point
  const k = tlLocal(c), g = tlGeom(c, k), [nx, ny] = TL_ANCH[b.dataset.a], a = g.rot * Math.PI / 180;
  const dx = (nx - g.ax) * g.Wb, dy = (ny - g.ay) * g.Hb, shift = [dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)];
  if (c.kf.pos) c.kf.pos.forEach(e2 => { e2[1] = [e2[1][0] + shift[0], e2[1][1] + shift[1]]; }); else c.p.pos = [c.p.pos[0] + shift[0], c.p.pos[1] + shift[1]];
  c.p.anchor = b.dataset.a; tlChanged(); };
$('#tl-mute').addEventListener('change', e => { const c = tlSelClip(); if (!c) return; tlPush(); c.p.mute = e.target.checked; tlChanged(); });
$('#tl-blend').addEventListener('change', e => { const c = tlSelClip(); if (!c) return; tlPush(); c.p.blend = e.target.value; tlChanged(); });
function tlFitFill(fill) {
  const c = tlSelClip(); if (!c) return; const m = tlMediaOf(c), W = tlW(), H = tlH(), mw = m.w || W, mh = m.h || H, k0 = Math.min(W / mw, H / mh);
  tlPush(); const s = fill ? Math.max(W / mw, H / mh) / k0 * 100 : 100;
  for (const p of ['scale', 'scaleW', 'scaleH', 'pos']) delete c.kf[p];
  Object.assign(c.p, { scale: Math.round(s * 10) / 10, scaleW: Math.round(s * 10) / 10, scaleH: Math.round(s * 10) / 10, pos: [W / 2, H / 2], anchor: 'mc' }); tlChanged();
}
$('#tl-fitf').onclick = () => tlFitFill(false); $('#tl-fillf').onclick = () => tlFitFill(true);
/* Time Remapping: speed keeps the first frame, the clip gets shorter / longer (keyframes stretch with it) */
function tlSetSpeed(sp) {
  const c = tlSelClip(); if (!c) return; const m = tlMediaOf(c);
  sp = clamp(Math.round(sp * 100) / 100, 0.1, 5); if (sp === c.speed) return;
  const srcLen = c.dur * c.speed / FPS;
  let dur = Math.max(1, Math.round(srcLen / sp * FPS));
  const next = TL.clips.filter(x => x.track === c.track && x.id !== c.id && x.start >= c.start + c.dur).reduce((a, x) => Math.min(a, x.start), Infinity);
  dur = Math.min(dur, next - c.start);
  if ((m.kind === 'video' || m.kind === 'audio') && m.dur) dur = Math.min(dur, Math.floor((m.dur - c.in) * FPS / sp));
  const r = dur / c.dur;
  for (const p in c.kf) c.kf[p] = c.kf[p].map(e => [Math.round(e[0] * r), e[1]]);
  c.speed = sp; c.dur = Math.max(1, dur); TL.dirtyTL = true; tlPaintFx();
}
$('#tl-speed').addEventListener('input', e => tlSetSpeed(0.1 * Math.pow(50, +e.target.value / 1000)));
$('#tl-speed-n').addEventListener('input', e => { if (+e.target.value) tlSetSpeed(+e.target.value / 100); });
$('#tl-speed-pre').onclick = e => { const b = e.target.closest('button'); if (b) { tlPush(); tlSetSpeed(+b.dataset.s); tlChanged(); } };

/* ---------------------------------------------------------------- audio fades (timeline handles) */
function tlFadeGain(c, lt) {
  const L = c.dur / FPS, fi = c.p.fadeIn || 0, fo = c.p.fadeOut || 0; let g = 1;
  if (fi > 0) g *= clamp(lt / fi, 0, 1); if (fo > 0) g *= clamp((L - lt) / fo, 0, 1); return g;
}
async function tlNormQuiet(c) {            // Normalize on import (Settings): the same measurement, without the button and the message
  const m = tlMediaOf(c); if (!m || !m.id) return;
  try { const r = await fetch('/api/tl/loudness', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ media: m.id, kind: m.kind === 'audio' ? 'audio' : 'clip', in: c.in, dur: c.dur / FPS * c.speed, chan: 'stereo', pan: 0, target: -14 }) }), j = await r.json();
    if (r.ok && TL.clips.includes(c) && !c.p.gain) { c.p.gain = j.gain; tlChanged(); } } catch (e) {}
}
async function tlNormalize(c) {            // Normalize to -14 LUFS: the server measures the clip, the answer is a gain in dB
  const m = tlMediaOf(c); if (!m || !(m.audio || m.kind === 'audio')) { toast('That clip has no sound.', 'bad'); return; }
  const b = $('#tl-norm'); b.disabled = true; b.dataset.t = b.innerHTML; b.innerHTML = '<span class="tut-spin"></span> Measuring&hellip;';
  try {
    const r = await fetch('/api/tl/loudness', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ media: m.id, kind: m.kind === 'audio' ? 'audio' : 'clip', in: c.in, dur: c.dur / FPS * c.speed, chan: c.p.chan || 'stereo', pan: c.p.pan || 0, target: -14 }) }), j = await r.json();
    if (!r.ok) { toast(j.error || 'Could not measure the loudness.', 'bad'); return; }
    if (!TL.clips.includes(c)) return;
    tlPush(); c.p.gain = j.gain; tlChanged();
    toast(`<b>Normalized.</b> This clip measured ${j.lufs.toFixed(1)} LUFS, so its gain is now ${j.gain > 0 ? '+' : ''}${j.gain.toFixed(1)} dB (= &minus;14 LUFS at 100% volume).`, 'ok');
  } catch (e) { toast('Could not measure the loudness.', 'bad'); }
  finally { b.disabled = false; b.innerHTML = b.dataset.t; }
}
$('#tl-norm').onclick = () => { const c = tlSelClip(); if (c) tlNormalize(c); };
$('#tl-gain-rs').onclick = () => { const c = tlSelClip(); if (c) { tlPush(); c.p.gain = 0; tlChanged(); } };
$('#tl-chan').onchange = e => { const c = tlSelClip(); if (c) { tlPush(); c.p.chan = e.target.value; tlChanged(); } };
/* Audio crossfade: two sound clips overlapping on the same audio track fade into each other over the overlap, automatically */
function tlXfadeFix() {
  for (const tr of tlARows()) {
    const row = TL.clips.filter(c => c.track === tr).sort((a, b) => a.start - b.start);
    for (const c of row) {
      const e = c.start + c.dur;
      const prev = row.find(o => o !== c && o.start < c.start && o.start + o.dur > c.start && o.start + o.dur < e), next = row.find(o => o !== c && o.start > c.start && o.start < e && o.start + o.dur > e);
      const set = (flag, key, ov) => { if (ov > 0) { if (c[flag] !== ov) { c[flag] = ov; c.p[key] = Math.round(ov / FPS * 1000) / 1000; } }
        else if (c[flag]) { if (Math.abs((c.p[key] || 0) - c[flag] / FPS) < 0.002) c.p[key] = 0; delete c[flag]; } };
      set('xfi', 'fadeIn', prev ? prev.start + prev.dur - c.start : 0); set('xfo', 'fadeOut', next ? e - next.start : 0);
    }
  }
}
/* Auto-duck, shown: where a video clip is speaking, the waveform of a ducked track shrinks (same rule as the preview: the
   music drops to about a fifth, fast, and comes back over half a second) */
function tlDuckSpans(c) {
  if (tlIsV(c.track) || !(TL.tracks[c.track] || {}).duck) return null;
  const sp = TL.clips.filter(v => tlIsV(v.track) && !v.audioOnly && !v.p.mute && !tlHidden(v.track) && !tlMutedA(v.track) && !tlCurveOn(v) && (tlMediaOf(v) || {}).audio && v.start < c.start + c.dur + 20 && v.start + v.dur > c.start - 20)
    .map(v => [v.start, v.start + v.dur]).sort((a, b) => a[0] - b[0]), out = [];
  for (const s of sp) { const l = out[out.length - 1]; if (l && s[0] <= l[1]) l[1] = Math.max(l[1], s[1]); else out.push(s.slice()); }
  return out.length ? out : null;
}
function tlDuckAt(spans, f) {
  let g = 1; const att = 0.1 * FPS, rel = 0.5 * FPS;
  for (const [a, b] of spans) { if (f < a || f > b + rel) continue; g = Math.min(g, f <= b ? 1 - 0.82 * clamp((f - a) / att, 0, 1) : 0.18 + 0.82 * clamp((f - b) / rel, 0, 1)); }
  return g;
}
const tlHasSound = c => { const m = tlMediaOf(c); return !tlIsV(c.track) && m && (m.audio || m.kind === 'audio'); };
function tlDrawFades(x, c, X0, X1, y0, y1) {
  const pps = TL.view.pps, fi = (c.p.fadeIn || 0) * pps, fo = (c.p.fadeOut || 0) * pps, top = y0 + 4, bot = y1 - 5;
  x.fillStyle = 'rgba(0,0,0,.32)';
  if (fi > 0) { x.beginPath(); x.moveTo(X0, top); x.lineTo(X0 + fi, top); x.lineTo(X0, bot); x.closePath(); x.fill(); }
  if (fo > 0) { x.beginPath(); x.moveTo(X1, top); x.lineTo(X1 - fo, top); x.lineTo(X1, bot); x.closePath(); x.fill(); }
  if (c.xfi) { const w = c.xfi / FPS * pps; x.fillStyle = 'rgba(94,234,212,.30)'; x.fillRect(X0, y0 + 1, w, y1 - y0 - 2); x.strokeStyle = 'rgba(94,234,212,.95)'; x.lineWidth = 1.4;
    x.beginPath(); x.moveTo(X0, top); x.lineTo(X0 + w, bot); x.moveTo(X0, bot); x.lineTo(X0 + w, top); x.stroke(); }
  x.strokeStyle = 'rgba(255,255,255,.8)'; x.lineWidth = 1.3; x.beginPath();               // the fade curve
  x.moveTo(X0, bot); x.quadraticCurveTo(X0 + fi * 0.45, top + (bot - top) * 0.12, X0 + fi, top); x.lineTo(X1 - fo, top); x.quadraticCurveTo(X1 - fo * 0.45, top + (bot - top) * 0.12, X1, bot); x.stroke();
  if (X1 - X0 < 26) return;
  const hs = [['fadeIn', Math.max(X0 + 5, X0 + fi)], ['fadeOut', Math.min(X1 - 5, X1 - fo)]];
  const hov = TL.drag && TL.drag.c === c && /^fade/.test(TL.drag.kind) ? TL.drag.kind : (!TL.drag && TL.hoverX != null ? tlFadeHandleAt(c, TL.hoverX, TL.hoverY) : null);
  const near = !!hov || (TL.hoverX != null && TL.hoverX >= X0 && TL.hoverX <= X1 && TL.hoverY >= y0 && TL.hoverY < y1) || c.id === TL.sel;
  for (const [k, hx] of hs) { const on = hov === k, rad = on ? 6 : near || c.p[k] > 0 ? 4.2 : 2.6;
    x.fillStyle = '#fff'; x.strokeStyle = on ? ACC : 'rgba(0,0,0,.6)'; x.lineWidth = on ? 2 : 1; x.beginPath(); x.arc(hx, top + 3, rad, 0, 6.2832); x.fill(); x.stroke(); }
}
function tlFadeHandleAt(c, X, Y) {
  if (!tlHasSound(c)) return null;
  const R = tlRows()[c.track], X0 = tlXof(c.start), X1 = tlXof(c.start + c.dur), pps = TL.view.pps;
  if (X1 - X0 < 26 || Y > R[0] + 17) return null;
  if (Math.abs(X - Math.max(X0 + 5, X0 + (c.p.fadeIn || 0) * pps)) <= 7) return 'fadeIn';
  if (Math.abs(X - Math.min(X1 - 5, X1 - (c.p.fadeOut || 0) * pps)) <= 7) return 'fadeOut';
  return null;
}

/* ---------------------------------------------------------------- playback resolution (scrub copies) */
TL.pres = (() => { try { const v = +localStorage.getItem('videoedit.tlpres'); return [1, 2, 4].includes(v) ? v : 2; } catch (e) { return 2; } })();
$('#tl-pres').value = String(TL.pres);
$('#tl-pres').onchange = e => { TL.pres = +e.target.value; try { localStorage.setItem('videoedit.tlpres', TL.pres); } catch (er) {} TL.dirtyTL = true; tlPaintBin(); };
function tlPlayUrl(m) {
  if (TL.pres === 1 || !m.id || !(m.kind === 'video' || m.kind === 'gif')) return m.url;
  const h = TL.pres === 2 ? 540 : 270, sc = m.scrub || (m.scrub = {});
  if (!sc[h]) { sc[h] = { status: 'req', pct: 0 }; tlReqScrub(m, h); }
  return sc[h].status === 'ready' ? sc[h].url : m.url;
}
async function tlReqScrub(m, h) {
  const st = m.scrub[h];
  try {
    for (;;) {
      const j = await fetch(`/api/clip/${m.id}/scrub/${h}`, { method: 'POST' }).then(r => r.json());
      if (j.status === 'ready') { Object.assign(st, { status: 'ready', url: j.url, pct: 100 }); break; }
      if (j.status !== 'processing') { st.status = 'same'; break; }
      st.pct = j.pct; st.status = 'processing'; tlPaintBin();
      await new Promise(r => setTimeout(r, 700));
      if (!TL.mediaById[m.lid]) return;
    }
  } catch (e) { st.status = 'same'; }
  tlPaintBin(); TL.dirtyTL = true;
}
function tlScrubNote(m) {
  if (TL.pres === 1 || !m.scrub) return '';
  const st = m.scrub[TL.pres === 2 ? 540 : 270];
  return st && st.status === 'processing' ? ` · smooth preview ${st.pct || 0}%` : '';
}

function tlTextDefaults() {
  return { text: 'Your text', font: 'Arial Black', size: Math.round(Math.min(tlW(), tlH()) / 9), bold: true, italic: false, color: '#ffffff', align: 'center', lh: 1.15,
    ol: { on: false, w: 6, color: '#000000', pos: 'outside' }, sh: { on: true, x: 0, y: 6, blur: 14, color: '#000000', op: 55 },
    gl: { on: false, size: 28, str: 3, color: '#3cf0ff' } };
}
function tlTextMedia(c) {
  const e = tlTxEnt(c);
  return { kind: 'text', name: (c.text.text.split('\n')[0] || ' ').slice(0, 48), status: 'ready', w: e.cv.width, h: e.cv.height, audio: false, dur: 0 };
}
const tlAnimDefaults = () => ({ in: { type: 'none', dur: 0.4 }, out: { type: 'none', dur: 0.4 }, loop: { type: 'none', dur: 0.5 } });
/* ---------------------------------------------------------------- text layers */
const TXA = {
  in: [['none', 'None', '&#10672;'], ['typewriter', 'Typewriter', '&#9000;'], ['fade', 'Fade In', '&#9680;'], ['slideup', 'Slide Up', '&#8673;'],
       ['pop', 'Pop (spring)', '&#10042;'], ['blurin', 'Blur In', '&#9676;'], ['flipup', 'Flip Up', '&#10514;'], ['bounce', 'Bounce', '&#10515;'], ['glitch', 'Glitch', '&#9638;'], ['scatter', 'Letter Scatter', '&#10040;'], ['letterpop', 'Letter Pop', '&#9679;'], ['wordpop', 'Word Pop', '&#9638;'], ['rise', 'Letters Rise', '&#8679;'], ['slam', 'Letter Slam', '&#9660;']],
  out: [['none', 'None', '&#10672;'], ['fadeout', 'Fade Out', '&#9681;'], ['slidedown', 'Slide Down', '&#8675;'], ['shrink', 'Scale Down', '&#10530;'], ['blurout', 'Blur Out', '&#9676;'], ['scatterout', 'Letter Scatter', '&#10040;']],
  loop: [['none', 'None', '&#10672;'], ['pulse', 'Pulse', '&#9825;'], ['flicker', 'Flicker', '&#9889;'], ['wave', 'Wave', '&#12336;'], ['glitch', 'Glitch', '&#9638;'], ['neon', 'Neon', '&#10022;']],
};
const TXA_DEF = { typewriter: 0.5, fade: 0.3, slideup: 0.6, pop: 0.45, blurin: 0.4, flipup: 0.45, fadeout: 0.35, slidedown: 0.4, shrink: 0.35, blurout: 0.4, pulse: 0.5, flicker: 0.5, wave: 0.6, bounce: 0.7, glitch: 0.5, neon: 1.2, scatter: 0.8, scatterout: 0.7, letterpop: 0.7, wordpop: 0.9, rise: 0.7, slam: 0.6 };
const TXA_NOTE = {
  none: '', typewriter: 'Characters appear one by one.', letterpop: 'Letters pop in one after another and overshoot a little.', wordpop: 'Each word pops in on its own with a little overshoot and tilt (lyrics).', rise: 'Letters spring up from below, one after another.', slam: 'Letters slam down from big, one after another.', scatter: 'Every letter flies in from a random place, spinning, and settles into the word.', scatterout: 'The word breaks up: every letter flies off its own way and fades.', fade: 'Opacity eases in.', slideup: 'Rises 160 px with an ease-out; motion blur while it moves fast.',
  pop: 'Scales up from 0 with a spring overshoot.', bounce: 'Drops in and bounces to rest.', glitch: 'Digital jitter with a colour split.',
  blurin: 'Starts heavily blurred, sharpens into focus.', flipup: 'Tilts up on the X axis (3D perspective).',
  fadeout: 'Opacity eases out.', slidedown: 'Drops 160 px and fades.', shrink: 'Scales down to nothing.', blurout: 'Blurs away as it fades.',
  pulse: 'Breathes 100% → 105% → 100% every cycle.', flicker: 'Random neon-sign dropouts.', wave: 'Floats up and down on a sine wave.', neon: 'Neon tube flicker with glow.',
};
const txaName = (sl, t) => (TXA[sl].find(x => x[0] === t) || ['', t])[1];
const TXA_EO = 1 - Math.exp(-6), TXA_S0 = 1 / (1 + Math.exp(5)), TXA_S1 = 1 / (1 + Math.exp(-5));
const TXA_SLIDE = 160, TXA_BLUR = 24, TXA_PERSP = 1400, TXA_SIGMAX = 30;
/* --- the same formulas as app.py (txa_*), line for line, so the preview is the render */
const txaEO = q => (1 - Math.exp(-6 * q)) / TXA_EO;                                        // ease-out 1 - exp(-6t)
const txaEIO = q => (1 / (1 + Math.exp(-10 * (q - 0.5))) - TXA_S0) / (TXA_S1 - TXA_S0);       // sigmoid ease-in-out
const txaSpring = q => txaEO(q) + 0.9 * Math.exp(-4 * q) * Math.sin(2 * Math.PI * q);        // + damped spring
const txaHash = s => { const r = Math.sin(s * 12.9898 + 78.233) * 43758.5453; return r - Math.floor(r); };   // repeatable 0..1 for step s
function txaDurs(a, L) {
  let din = a.in.type !== 'none' ? a.in.dur : 0, dout = a.out.type !== 'none' ? a.out.dur : 0;
  if (din + dout > L && L > 0) { const k = L / (din + dout); din *= k; dout *= k; }
  return [din, dout];
}
function txaMotion(a, u, L, size) {
  const [din, dout] = txaDurs(a, L); let dx = 0, dy = 0, sc = 1, fa = 0;
  if (din > 0) { const qi = clamp(u / din, 0, 1);
    if (a.in.type === 'slideup') dy = dy + TXA_SLIDE * (1 - txaEO(qi));
    else if (a.in.type === 'pop') sc = sc * txaSpring(qi);
    else if (a.in.type === 'flipup') fa = fa + 90 * (1 - txaEO(qi));
    else if (a.in.type === 'bounce') dy = dy - 1.4 * TXA_SLIDE * Math.abs(Math.cos(3 * Math.PI * qi)) * (1 - qi) * (1 - qi);
    else if (a.in.type === 'glitch') dx = dx + 0.35 * size * (1 - qi) * (2 * txaHash(Math.floor(u * 15 + 1e-6)) - 1); }
  if (dout > 0) { const vo = clamp((u + 1 / FPS - (L - dout)) / dout, 0, 1);
    if (a.out.type === 'slidedown') dy = dy + TXA_SLIDE * txaEIO(vo);
    else if (a.out.type === 'shrink') sc = sc * (1 - txaEIO(vo)); }
  const P = a.loop.dur;
  if (a.loop.type === 'pulse') sc = sc * (1 + 0.05 * (0.5 - 0.5 * Math.cos(2 * Math.PI * u / P)));
  else if (a.loop.type === 'wave') dy = dy - 0.12 * size * Math.sin(2 * Math.PI * u / P);
  else if (a.loop.type === 'glitch') { const ph = u / P - Math.floor(u / P); dx = dx + 0.3 * size * clamp((0.18 - ph) * 1e6, 0, 1) * (2 * txaHash(Math.floor(u * 15 + 1e-6)) - 1); }
  return [dx, dy, sc, fa];
}
function txaFlicker(u, P) {
  const s = Math.floor(u / (P / 6) + 1e-9); let r = Math.sin(s * 12.9898 + 78.233) * 43758.5453; r -= Math.floor(r);
  return r < 0.2 ? 0.12 : r < 0.32 ? 0.55 : 1;
}
function txaLook(a, u, L) {
  const [din, dout] = txaDurs(a, L); let al = 1, bl = 0;
  if (din > 0) { const qi = clamp(u / din, 0, 1), t = a.in.type;
    if (t === 'fade') al *= txaEO(qi);
    else if (t === 'slideup' || t === 'flipup') al *= txaEO(clamp(2 * qi, 0, 1));
    else if (t === 'pop') al *= txaEO(clamp(3 * qi, 0, 1));
    else if (t === 'blurin') { al *= txaEO(qi); bl += TXA_BLUR * (1 - txaEO(qi)); }
    else if (t === 'bounce') al *= txaEO(clamp(4 * qi, 0, 1));
    else if (t === 'glitch' && qi < 1) al *= txaHash(Math.floor(u * 15 + 1e-6) + 7) < 0.3 ? 0.35 : 1; }
  if (dout > 0) { const vo = clamp((u + 1 / FPS - (L - dout)) / dout, 0, 1), t = a.out.type;
    if (t === 'fadeout') al *= 1 - txaEIO(vo);
    else if (t === 'slidedown' || t === 'shrink') al *= 1 - txaEIO(clamp(2 * vo - 1, 0, 1));
    else if (t === 'blurout') { al *= 1 - txaEIO(vo); bl += TXA_BLUR * txaEIO(vo); } }
  if (a.loop.type === 'flicker') al *= txaFlicker(u, a.loop.dur);
  else if (a.loop.type === 'neon') { const P = a.loop.dur; al *= 0.86 + 0.14 * Math.sin(2 * Math.PI * u / P); if (txaHash(Math.floor(u / (P / 8) + 1e-9) + 3) < 0.07) al *= 0.35; }
  return [al, bl];
}
const txaMB = v => v < 4 ? 0 : Math.min(24, 0.22 * (v - 4));                                 // motion blur: slow = sharp
const txaPad = sig => sig > 0 ? Math.ceil(3 * sig) + 2 : 0;
const TXA_SCATTER = 20;                        // pictures of the letters on their way in
function txaChars(a, k, L, n) {
  const [din] = txaDurs(a, L);
  { const dout = txaDurs(a, L)[1], N = Math.round(L * FPS);          // leaving: Letter Scatter out plays its pictures backwards from "settled"
    if (a.out.type === 'scatterout' && dout > 0 && n > 0) { const nout = Math.max(1, Math.floor(dout * FPS + 0.5)); if (k >= N - nout) return -1000 - Math.min(TXA_SCATTER - 1, Math.floor((k - (N - nout)) * TXA_SCATTER / nout)); } }
  if (TXA_PICS_IN.includes(a.in.type) && din > 0 && n > 0) { const nin = Math.max(1, Math.floor(din * FPS + 0.5)); return k >= nin ? n : -1 - Math.min(TXA_SCATTER - 1, Math.floor(k * TXA_SCATTER / nin)); }   // (negative = scatter picture number)
  if (a.in.type !== 'typewriter' || din <= 0 || n <= 0) return n;
  const nin = Math.max(1, Math.floor(din * FPS + 0.5));
  return k >= nin ? n : Math.min(n, Math.floor((k + 1) * n / nin));
}
/* frame k of a text clip: [opacity, blur sigma X, blur sigma Y (text-picture px), motion] */
function txaFrame(c, k) {
  const e = tlTxEnt(c), a = c.anim, L = c.dur / FPS, size = c.text ? c.text.size : 100, bw = e.tw, bh = e.th, u = k / FPS;
  const m = txaMotion(a, u, L, size), m2 = txaMotion(a, (k > 0 ? k - 1 : k + 1) / FPS, L, size);
  const us = tlVal(c, 'scale', k) / 100, S = us * m[2];
  const [al, bl] = txaLook(a, u, L), rad = d => d * Math.PI / 180;
  const vy = Math.abs(m[1] - m2[1]) + Math.abs(Math.cos(rad(m[3])) - Math.cos(rad(m2[3]))) * bh / 2 * S;
  const vs = Math.abs(m[2] - m2[2]) * us * Math.max(bw, bh) / 2;
  const iso = Math.sqrt(bl * bl + txaMB(vs) ** 2), sy = Math.sqrt(iso * iso + txaMB(vy) ** 2);
  const Sx = Math.max(0.05, S), Sy = Math.max(0.05, S * Math.max(0.2, Math.cos(rad(m[3]))));
  const gx = Math.min(TXA_SIGMAX, iso / Sx), gy = Math.min(TXA_SIGMAX, sy / Sy);
  return [clamp(tlVal(c, 'opacity', k) / 100 * al, 0, 1), gx >= 0.3 ? gx : 0, gy >= 0.3 ? gy : 0, m];
}
/* the styled text picture (drawn by the Image Editor's own text code), cached per style */
const TLTX = new Map(); let TLTXW = new WeakMap();
/* A font from the PC loads the first time something is drawn with it. Until then the words come out in a stand-in face, so every picture of text
   is thrown away and drawn again when a font arrives, and an export waits for the fonts it uses. */
function fontsRedraw() {
  TLTX.clear(); TLTXW = new WeakMap(); if (typeof TLTXS !== 'undefined') TLTXS.clear(); if (typeof TL !== 'undefined') TL.dirtyTL = true; S.dirty = true;
  if (typeof IM !== 'undefined' && IM.layers && IM.layers.some(L => L.type === 'text')) { IM.layers.forEach(L => { if (L.type === 'text' && L.t) try { imRefresh(L); } catch (e) {} }); IM.dirty = true; }
  if (!S.playing && S.phase === 'overlays' && typeof renderActive === 'function') try { renderActive(); } catch (e) {}
}
document.fonts.addEventListener('loadingdone', e => { if (e.fontfaces && e.fontfaces.length) fontsRedraw(); });
async function fontsReady() {
  const L = [...TL.clips.filter(c => c.text).map(c => c.text), ...(S.govs || []).filter(o => o.t).map(o => o.t)], seen = new Set();
  await Promise.race([Promise.all(L.map(t => { const f = imFont(t); if (seen.has(f)) return 0; seen.add(f); return document.fonts.load(f, t.text || 'A').catch(() => 0); })), new Promise(z => setTimeout(z, 8000))]);
}
/* letters that jump in big (Slam), from below (Rise) or overshoot need room round the text, or its picture cuts them off flat */
const txAnimPad = c => { const a = (c.anim && c.anim.in && c.anim.in.type) || ''; return Math.ceil(c.text.size * ({ slam: 1.3, rise: 0.75, letterpop: 0.3, wordpop: 0.4 }[a] || 0)); };
function tlTxEnt(c) {
  if (c.pic) return c.pic;
  const ap = txAnimPad(c); let e = TLTXW.get(c.text);
  if (!e || e.ap !== ap) {
    const key = JSON.stringify(c.text) + '|' + ap;
    e = TLTX.get(key);
    if (!e) {
      const r = imRenderText({ t: c.text, ap });
      e = { ap, cv: r.cv, P: r.P, tw: r.tw, th: r.th, n: c.text.text.replace(/\n/g, '').length, pre: [], key };
      TLTX.set(key, e); if (TLTX.size > 40) TLTX.delete(TLTX.keys().next().value);
    }
    TLTXW.set(c.text, e);
  }
  return e;
}
/* Letter Scatter, picture i of TXA_SCATTER: the finished text cut into its letters; each one starts somewhere else in the box,
   turned, small and faint, and eases home (the later letters a little later). The last picture is almost the finished text. */
/* letter / word animations (pictures like Letter Scatter): every letter of the styled text moves on its own, the plate stays */
var TXA_PICS_IN = ['scatter', 'letterpop', 'wordpop', 'rise', 'slam'];
const txBack = u => { const k = 2.2, v = u - 1; return 1 + (k + 1) * v * v * v + k * v * v; };
function txLetterPic(t, mode, i, ap, P) {
  const q = (i + 1) / (TXA_SCATTER + 1), chars = (t.text || '').replace(/\n/g, ''), n = Math.max(1, chars.length);
  const wid = []; let w = -1, prev = ' '; for (const ch of chars) { if (ch !== ' ' && prev === ' ') w++; wid.push(Math.max(0, w)); prev = ch; } const nw = Math.max(1, w + 1);
  const fn = (j) => {
    if (mode === 'wordpop') { const u = clamp((q - wid[j] / nw * 0.6) / 0.4, 0, 1); return { s: Math.max(0.001, txBack(u)), a: clamp(u * 3, 0, 1), r: (1 - u) * (wid[j] % 2 ? 0.25 : -0.25), dy: 0 }; }
    const u = clamp((q - j / n * 0.6) / 0.4, 0, 1);
    if (mode === 'rise') return { s: 1, a: clamp(u * 2.5, 0, 1), r: 0, dy: (1 - txBack(u)) * t.size * 0.7 };
    if (mode === 'slam') { const e = 1 - Math.pow(1 - u, 3); return { s: 1 + 1.6 * (1 - e), a: clamp(u * 2, 0, 1), r: 0, dy: 0 }; }
    return { s: Math.max(0.001, txBack(u)), a: clamp(u * 3, 0, 1), r: 0, dy: 0 };          // letterpop
  };
  return imRenderText({ t, ap, P }, null, fn).cv;
}
function txScatter(c, e, i) {
  const t = c.text, cv = e.cv, W = cv.width, H = cv.height, out = imCanvas(W, H), x = out.getContext('2d'), P = e.P || 0;
  const mc = imCanvas(1, 1).getContext('2d'); mc.font = imFont(t); if (t.ls && 'letterSpacing' in mc) mc.letterSpacing = t.ls + 'px';
  const lines = (t.text.length ? t.text : ' ').split('\n'), ws = lines.map(q => mc.measureText(q || ' ').width), tw = Math.max(1, ...ws), lh = t.size * (t.lh || 1.15), band = (H - 2 * P) / lines.length;
  const p = (i + 1) / (TXA_SCATTER + 1); let seed = 7, idx = 0, total = t.text.replace(/\n/g, '').length || 1;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  lines.forEach((ln, li) => { const x0 = t.align === 'center' ? P + (tw - ws[li]) / 2 : t.align === 'right' ? P + tw - ws[li] : P; let acc = 0;
    for (let j = 0; j < ln.length; j++) { const w0 = mc.measureText(ln.slice(0, j)).width, w1 = mc.measureText(ln.slice(0, j + 1)).width; acc = w1;
      const rx = rnd(), ry = rnd(), rr = rnd(), st = idx++ / total; if (ln[j] === ' ') continue;
      const a = j === 0 ? 0 : x0 + w0 - 1, b = j === ln.length - 1 ? W : x0 + w1 + 1, y0 = lines.length === 1 ? 0 : Math.max(0, P + li * lh - lh * 0.12), hh = lines.length === 1 ? H : Math.min(H - y0, lh * 1.24);
      const q = clamp((p * 1.55 - st * 0.55), 0, 1), ez = 1 - Math.pow(1 - q, 3), cx = (a + b) / 2, cy = y0 + hh / 2;
      const sx = rx * W, sy = ry * H, px2 = sx + (cx - sx) * ez, py2 = sy + (cy - sy) * ez, rot = (rr - 0.5) * 2.6 * (1 - ez), sc = 0.35 + 0.65 * ez;
      x.save(); x.globalAlpha = clamp(q * 1.6, 0, 1); x.translate(px2, py2); x.rotate(rot); x.scale(sc, sc); x.drawImage(cv, a, y0, b - a, hh, -(b - a) / 2, -hh / 2, b - a, hh); x.restore(); }
    void acc; void band; });
  return out;
}
function tlTxPre(c, n) {           // typewriter: the picture with only the first n characters
  const e = tlTxEnt(c);
  if (n <= -1000) { const i = TXA_SCATTER - 1 - (-1000 - n); e.sc = e.sc || []; return e.sc[i] || (e.sc[i] = txScatter(c, e, i)); }       // (the same pictures, last to first)
  if (n < 0) { const i = -1 - n, ty = c.anim && c.anim.in.type;
    if (ty && ty !== 'scatter' && TXA_PICS_IN.includes(ty)) { e.li = e.li || {}; const A = e.li[ty] = e.li[ty] || []; return A[i] || (A[i] = txLetterPic(c.text, ty, i, e.ap)); }
    e.sc = e.sc || []; return e.sc[i] || (e.sc[i] = txScatter(c, e, i)); }
  if (n >= e.n) return e.cv;
  return e.pre[n] || (e.pre[n] = imRenderText({ t: c.text }, n).cv);
}
const TLTXS = new Map();
function tlTxMaxSig(c) {           // strongest blur in the clip -> the clear margin round the picture (same as the render)
  const key = JSON.stringify([c.anim, c.dur, c.p.scale, c.kf.scale || null, tlTxEnt(c).key]);
  let v = TLTXS.get(key);
  if (v == null) { v = 0; for (let k = 0; k < c.dur; k++) { const f = txaFrame(c, k); v = Math.max(v, f[1], f[2]); } TLTXS.set(key, v); if (TLTXS.size > 60) TLTXS.delete(TLTXS.keys().next().value); }
  return v;
}
/* corners of the text (frame px) at local frame k: scale -> 3D tilt about X -> rotation -> position */
function tlTxCorners(c, k, w, h) {
  const f = txaFrame(c, k), [dx, dy, sc, fa] = f[3];
  const S = tlVal(c, 'scale', k) / 100 * sc, R = tlVal(c, 'rot', k) * Math.PI / 180, F = fa * Math.PI / 180, pos = tlVal(c, 'pos', k);
  const PX = pos[0] + dx, PY = pos[1] + dy, cF = Math.cos(F), sF = Math.sin(F), cR = Math.cos(R), sR = Math.sin(R);
  return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([u, v]) => {
    const y = v * S, kk = TXA_PERSP / (TXA_PERSP + y * sF), x2 = u * S * kk, y2 = y * cF * kk;
    return [PX + x2 * cR - y2 * sR, PY + x2 * sR + y2 * cR]; });
}
function tlTxQuad(c, k) { c = moClip(c); const e = tlTxEnt(c); return tlTxCorners(c, k, Math.max(e.tw, 20), Math.max(e.th, 20)); }
/* a directional Gaussian blur for the preview (SVG filter, one per sigma pair, like the render's gblur sigma / sigmaV) */
function tlBlurFilter(sx, sy) {
  const qx = Math.round(sx * 4) / 4, qy = Math.round(sy * 4) / 4, id = `tlb_${qx * 4}_${qy * 4}`;
  if (!document.getElementById(id)) {
    const svg = $('#tl-svgf'), ns = 'http://www.w3.org/2000/svg', f = document.createElementNS(ns, 'filter'), g = document.createElementNS(ns, 'feGaussianBlur');
    f.setAttribute('id', id); f.setAttribute('x', '0'); f.setAttribute('y', '0'); f.setAttribute('width', '1'); f.setAttribute('height', '1');
    f.setAttribute('filterUnits', 'userSpaceOnUse'); f.setAttribute('color-interpolation-filters', 'sRGB');
    f.setAttribute('width', '100000'); f.setAttribute('height', '100000');
    g.setAttribute('stdDeviation', `${qx} ${qy}`); g.setAttribute('edgeMode', 'none'); f.appendChild(g); svg.appendChild(f);
  }
  return `url(#${id})`;
}
let tlTxBuf = null;
function tlDrawText(x, c, k, s) {
  c = moClip(c);
  if (mbDraw(x, c, k, (y, kk, wt) => tlDrawText1(y, c, kk, s, wt))) return;
  tlDrawText1(x, c, k, s, 1);
}
function tlDrawText1(x, c, k, s, wt) {
  const e = tlTxEnt(c), L = c.dur / FPS, f = txaFrame(c, k), [, , , fa] = f[3];
  if (f[0] <= 0.001) return;
  let src = tlTxPre(c, txaChars(c.anim, k, L, e.n));
  const E = (f[1] || f[2]) ? txaPad(tlTxMaxSig(c)) : 0;
  if (E) {                                     // blur in the text picture's own pixels, with the same clear margin as the render
    const bw = src.width + 2 * E, bh = src.height + 2 * E;
    if (!tlTxBuf) tlTxBuf = document.createElement('canvas');
    if (tlTxBuf.width !== bw || tlTxBuf.height !== bh) { tlTxBuf.width = bw; tlTxBuf.height = bh; }
    const b = tlTxBuf.getContext('2d'); b.setTransform(1, 0, 0, 1, 0, 0); b.clearRect(0, 0, bw, bh);
    b.filter = tlBlurFilter(f[1], f[2]); b.drawImage(src, E, E); b.filter = 'none';
    src = tlTxBuf;
  }
  const w = src.width, h = src.height, [dx, dy, sc] = f[3];
  const S = tlVal(c, 'scale', k) / 100 * sc, R = tlVal(c, 'rot', k) * Math.PI / 180, pos = tlVal(c, 'pos', k);
  x.setTransform(s, 0, 0, s, 0, 0); x.translate(pos[0] + dx, pos[1] + dy); x.rotate(R);
  x.globalAlpha = f[0] * wt; x.globalCompositeOperation = wt < 1 ? 'lighter' : tlBlendOp(c.p.blend); x.filter = 'none'; x.imageSmoothingQuality = 'high';
  if (Math.abs(fa) < 0.01) { if (S > 0.0005) { x.scale(S, S); x.drawImage(src, -w / 2, -h / 2); } }
  else {                                       // Flip Up: true perspective, drawn as thin horizontal strips
    const F = fa * Math.PI / 180, cF = Math.cos(F), sF = Math.sin(F), n = Math.min(80, Math.max(8, Math.ceil(h / 6)));
    const Y = v => { const y = v * S; return y * cF * TXA_PERSP / (TXA_PERSP + y * sF); };
    for (let i = 0; i < n; i++) {
      const v0 = -h / 2 + h * i / n, v1 = -h / 2 + h * (i + 1) / n, vm = (v0 + v1) / 2, kk = TXA_PERSP / (TXA_PERSP + vm * S * sF);
      const ya = Y(v0), yb = Y(v1); if (yb - ya <= 0.01) continue;
      x.drawImage(src, 0, v0 + h / 2, w, v1 - v0, -w / 2 * S * kk, ya, w * S * kk, (yb - ya) + 0.6 / s);
    }
  }
  x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
}
function tlAddText() {
  const f = tlFrame(), dur = 3 * FPS;
  const free = tr => !TL.clips.some(c => c.track === tr && c.start < f + dur && c.start + c.dur > f);
  const tr = tlVRows().find(free) || tlVRows()[0];
  tlPush();
  const c = { id: 'c' + (++TL.seq), mid: null, track: tr, start: f, dur, in: 0, speed: 1, p: tlDefaults(), kf: {}, audioOnly: false,
    text: tlTextDefaults(), anim: tlAnimDefaults() };
  tlOverwrite(tr, f, f + dur, null); TL.clips.push(c); TL.sel = c.id; tlChanged();
  $('#tl-s-text').open = true; const ta = $('#tl-t-text'); ta.focus(); ta.select();
  tlMsg(`Text added on ${tr} - type it, then pick an animation below.`);
}
$('#tl-addtext').onclick = tlAddText; $('#tl-addadj').onclick = () => tlAddAdj();
/* the pictures an In animation plays through (Typewriter: one per character; Letter Scatter: TXA_SCATTER) - sent with the render */
const txaPlanFrames = (c, e) => c.anim.in.type === 'typewriter' ? Array.from({ length: e.n }, (_, i) => tlTxPre(c, i).toDataURL('image/png'))
  : TXA_PICS_IN.includes(c.anim.in.type) ? Array.from({ length: TXA_SCATTER }, (_, i) => tlTxPre(c, -1 - i).toDataURL('image/png')) : [];
const txaPlanOut = c => c.anim.out.type === 'scatterout' ? Array.from({ length: TXA_SCATTER }, (_, i) => tlTxPre(c, -1000 - i).toDataURL('image/png')) : [];
/* Export only: the text is drawn again at twice its size (every measure of its style doubled), so the renderer has finer edges to
   work with than the preview's own picture: smooth letters at any place, size and tilt. */
function tlTextHi(t, k) { const q = JSON.parse(JSON.stringify(t)); q.size *= k; if (q.ls) q.ls *= k; if (q.ol) q.ol.w *= k; if (q.sh) { q.sh.x *= k; q.sh.y *= k; q.sh.blur *= k; } if (q.gl) q.gl.size *= k;
  if (q.ol2) q.ol2.w *= k; if (q.ol3) q.ol3.w *= k; if (q.ex) q.ex.d *= k;
  if (q.plate) { if (q.plate.pad != null) q.plate.pad *= k; if (q.plate.olw) q.plate.olw *= k; if (q.plate.sh) q.plate.sh *= k; } return q; }
function tlTextPlan(c) {
  const e = tlTxEnt(c), ss = !c.pic && Math.max(e.cv.width, e.cv.height) * 2 <= 4096 ? 2 : 1;
  if (ss > 1) {
    const hc = { text: tlTextHi(c.text, ss), anim: c.anim }, P2 = e.P * ss, r = imRenderText({ t: hc.text, P: P2 }), he = { cv: r.cv, P: r.P, n: e.n };
    const url = cv => cv.toDataURL('image/png'), ty = c.anim.in.type;
    const tw = ty === 'typewriter' ? Array.from({ length: e.n }, (_, i) => url(imRenderText({ t: hc.text, P: P2 }, i).cv)) : ty === 'scatter' ? Array.from({ length: TXA_SCATTER }, (_, i) => url(txScatter(hc, he, i))) : TXA_PICS_IN.includes(ty) ? Array.from({ length: TXA_SCATTER }, (_, i) => url(txLetterPic(hc.text, ty, i, 0, P2))) : [];
    const two = c.anim.out.type === 'scatterout' ? Array.from({ length: TXA_SCATTER }, (_, i) => url(txScatter(hc, he, TXA_SCATTER - 1 - i))) : [];
    return { track: c.track, kind: 'text', media: null, start: c.start, dur: c.dur, in: 0, speed: 1, p: { ...c.p, crop: { ...c.p.crop } }, kf: c.kf, ke: c.ke || {},
      text: { img: url(r.cv), tw, two, n: TXA_PICS_IN.includes(ty) ? TXA_SCATTER : e.n, w: e.cv.width, h: e.cv.height, ss, size: c.text.size, box: [e.tw, e.th], anim: c.anim } };
  }
  const tw = txaPlanFrames(c, e);
  return { track: c.track, kind: 'text', media: null, start: c.start, dur: c.dur, in: 0, speed: 1, p: { ...c.p, crop: { ...c.p.crop } }, kf: c.kf, ke: c.ke || {},
    text: { img: e.cv.toDataURL('image/png'), tw, two: txaPlanOut(c), n: TXA_PICS_IN.includes(c.anim.in.type) ? TXA_SCATTER : e.n, w: e.cv.width, h: e.cv.height, size: c.text.size, box: [e.tw, e.th], anim: c.anim } };
}
