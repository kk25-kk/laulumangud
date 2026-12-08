// Run with node tests/fono-sync.test.cjs. Uses the production renderer and timing engine.
const vm = require('node:vm');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const script = html.split('<script>').at(-1).split('</script>')[0];
const data = fs.readFileSync(path.join(root, 'recording-cues.js'), 'utf8');
const gameIds = ['kooki', 'oravake', 'tihane', 'kuu', 'siil', 'tera', 'soori'];
let variants = 0, words = 0;
for (const id of gameIds) {
  const ink = [];
  const ctx = new Proxy({
    fillText(text, x, y) { if (y === 640 && x >= 170 && this.fillStyle === '#FFC93C') ink.push(text); },
    measureText(text) { return { width: text.length * 12 }; },
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
  }, {get(obj, key) { return key in obj ? obj[key] : () => {}; }});
  const element = { getContext: () => ctx, appendChild() {}, setAttribute() {}, lastChild: {} };
  const context = { location: { search: '?game='+id }, document: {getElementById:()=>element, querySelector:()=>element, createElement:()=>element}, URLSearchParams, Path2D: class { moveTo() {} lineTo() {} quadraticCurveTo() {} bezierCurveTo() {} closePath() {} }, window: {} };
  const cutoff = script.indexOf('  const playBtn =');
  const configure = script.slice(script.indexOf('  function configureRecordingAnimation'), script.indexOf('  function clearMusic'));
  const position = script.slice(script.indexOf('  const cueStart'), script.indexOf('  function frame'));
  vm.runInNewContext(data + script.slice(0,cutoff) + ' let recording, animationRepetitions = 1, animationSegments, beat = 0, EVENTS = window.patsu.events(); const START_BEAT = 0; function syncUi() {} ' + configure + position +
    'globalThis.inspect = (mode, time) => { recording = RECORDING_CUES[GAME_ID][mode]; configureRecordingAnimation(); const result = recordingPosition(time); render(result.beat, result); return result; };' +
    'globalThis.pose = (value) => poseAt(value); globalThis.position = (index, localBeat, fig) => figPosRaw(segs[index], localBeat, fig); globalThis.poseFor = (value, fig) => poseAt(value,fig); globalThis.events = () => window.patsu.events(); globalThis.segments = () => segs; globalThis.variants = RECORDING_CUES[GAME_ID];})();', context);
  for (const [mode, variant] of Object.entries(context.variants)) {
    assert.ok(fs.existsSync(path.join(root,'assets','audio',mode,id+(mode === 'fono' ? '.mp3' : '.m4a'))));
    context.inspect(mode, 0);
    const segments = context.segments();
    assert.ok(variant.lines.length > 0);
    if (id === 'siil') {
      assert.equal(segments.length, mode === 'fono' ? 16 : 9);
      if (mode === 'fono') {
      const references = {
        kooki: [28.02, 'kära!'], oravake: [13.84, 'silmad'],
        tihane: [31.44, 'metsa'], kuu: [43.32, 'ees!'],
        siil: [44.44, 'sisse!'], tera: [31.60, 'päeva'], soori: [19.68, 'käsi!'],
      };
      const [referenceTime, referenceWord] = references[id];
      ink.length = 0; context.inspect(mode, referenceTime + .001);
      assert.deepEqual(ink, [referenceWord], id+': measured phrase reference');
        assert.equal(segments[8].sw0, 1);
        assert.equal(segments[14].sw0, 2);
        const hold = context.inspect(mode, 22);
        assert.equal(hold.wordIndex, -1);
        assert.ok(context.pose(hold.beat).crouch > .999);
        assert.equal(context.pose(segments[8].start).crouch, 1);
        assert.equal(context.pose(segments[8].start + 1).crouch, 0);
        for (let fig=0;fig<10;fig++) {
          const before=context.position(7,4,fig), after=context.position(8,0,fig);
          assert.ok(Math.hypot(before.x-after.x,before.y-after.y)<.001);
        }
      }
    }
    if (mode === 'fono') {
      for (const [index, starts, stop, ticks] of variant.lines) {
        assert.equal(ticks.length, segments[index].len+1, id+': beat count');
        assert.equal(ticks[0], starts[0]);
        ticks.forEach((t,i) => {
          if (i) assert.ok(t > ticks[i-1]);
          const result = context.inspect(mode,t);
          if (i < ticks.length-1) assert.ok(Math.abs(result.beat-segments[index].start-i) < .00001, id+': musical beat '+t);
        });
        if (stop) {
          const next = variant.lines[variant.lines.findIndex(row=>row[0]===index)+1];
          if (next && next[1][0]>stop) {
            const a=context.inspect(mode,stop+.001), b=context.inspect(mode,next[1][0]-.001);
            assert.equal(a.beat,b.beat,id+': held pose'); assert.equal(a.wordIndex,-1); assert.equal(b.wordIndex,-1);
          }
        }
      }
      if (id === 'tihane') {
        assert.equal(segments[9].len,6); assert.equal(segments[10].len,2);
        assert.equal(segments[10].beatOffset,2);
        const a=context.inspect(mode,31.44), b=context.inspect(mode,32.38);
        assert.ok(Math.abs(a.beat-segments[9].start-5)<.00001);
        assert.equal(b.beat,segments[10].start);
        assert.ok(!context.events().some(e=>e.type==='tick'&&e.strong&&e.beat===segments[10].start));
        const baseline = context.poseFor(segments[9].start + .125, -1);
        for (let q = 1; q < 6; q++) {
          const pose = context.poseFor(segments[9].start + q + .125, -1);
          assert.ok(Math.abs(pose.ly-baseline.ly)<.00001, 'wings follow every musical beat');
        }
      }
      if (id === 'tera') {
        for (let q = 0; q < 6; q++) {
          const pose = context.poseFor(segments[5].start + q + .275, segments[5].leaderFig);
          assert.ok(pose.jump > 21, 'six dance pulses in two 3/4 bars');
        }
        for (const index of [10,12,18,20]) {
          const row=variant.lines.find(row=>row[0]===index), t=row[1].at(-1);
          const {beat:wordBeat}=context.inspect(mode,t);
          const leader=context.poseFor(wordBeat,segments[index].leaderFig);
          assert.ok(leader.crouch>.999,'leader crouches on poole/valla '+t);
          assert.ok(context.poseFor(wordBeat,-1).jump>0,'group jumps on poole/valla '+t);
        }
      }
      if (id === 'kooki') {
        const last=context.inspect(mode,28.02);
        assert.ok(Math.abs(last.beat-segments[11].start-2)<.00001);
        assert.equal(segments[10].len,3);
        assert.equal(context.pose(context.inspect(mode,27.98).beat).jump,0,'jump waits for kära');
        assert.ok(context.pose(context.inspect(mode,28.25).beat).jump>70,'jump peaks during kära');
      }
      if (id === 'siil') {
        assert.equal(context.inspect(mode,44.44).beat,segments[14].start+3);
        assert.ok(context.pose(context.inspect(mode,43.93).beat).shush>.99,'shush follows slowed musical beat');
      }
      if (id === 'oravake') {
        assert.equal(context.pose(context.inspect(mode,13.84).beat).eyes,0,'eyes begin on silmad');
        assert.ok(context.pose(context.inspect(mode,14.14).beat).eyes>.99);
      }
      if (id === 'soori') {
        const pose = context.poseFor(context.inspect(mode,14.56).beat,0);
        assert.equal(pose.crouch,1); assert.equal(pose.walk,0); assert.equal(pose.sway,0);
      }
    }
    for (const [index, starts, stop] of variant.lines) {
      const segment = segments[index];
      const expected = segment.words.flatMap(chunk => chunk.split(' '));
      if (starts[0] === null) {
        ink.length = 0;
        assert.equal(context.inspect(mode, starts[1] + .001).wordIndex, -1);
        assert.deepEqual(ink, []);
        continue;
      }
      assert.equal(starts.length, expected.length);
      starts.forEach((time, i) => {
        if (i > 0) { const prior = context.inspect(mode, time - .001); assert.equal(prior.wordIndex, i - 1); }
        ink.length = 0;
        const shown = context.inspect(mode, time+.001);
        assert.ok(shown.beat >= segment.start && shown.beat < segment.start + segment.len, id);
        assert.equal(shown.wordIndex, i);
        assert.deepEqual(ink, [expected[i]], id+'/'+mode+':'+time);
        words++;
      });
      if (stop) {
        ink.length = 0;
        assert.equal(context.inspect(mode, stop + .001).wordIndex, -1);
        assert.deepEqual(ink, []);
      }
    }
    assert.equal(context.inspect(mode, variant.end).beat, segments.at(-1).start);
    variants++;
  }
}
assert.equal(variants, 20);
console.log('Verified', words, 'yellow lyric cues across', variants, 'recordings and', gameIds.length, 'games.');
