// Unit tests for validated SMIL emitters in src/player/anim/track.ts and anim/flight.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { flight } from '../src/player/anim/flight.ts';
import {
  type CubicBezier,
  LINEAR,
  STANDARD,
  animateMotion,
  animateTransform,
  animateValue,
  setAttr,
} from '../src/player/anim/track.ts';

test('STANDARD and LINEAR constants are exported with valid cubic-bezier tuples', () => {
  assert.deepEqual(STANDARD, [0.4, 0, 0.2, 1]);
  assert.deepEqual(LINEAR, [0, 0, 1, 1]);
});

test('setAttr emits valid <set> and rejects NaN or negative begin', () => {
  const out = setAttr('opacity', 1, 0.55);
  assert.equal(out, '<set attributeName="opacity" to="1" begin="0.55s" fill="freeze"/>');
  assert.throws(() => setAttr('opacity', 1, -0.1), RangeError);
  assert.throws(() => setAttr('opacity', 1, Number.NaN), RangeError);
  assert.throws(() => setAttr('opacity', Number.NaN, 0), RangeError);
});

test('animateValue validates finite numbers, duration, and cubic-bezier control points', () => {
  const out = animateValue({ attributeName: 'opacity', from: 0, to: 1, dur: 0.5, begin: 0.2 });
  assert.match(out, /attributeName="opacity"/);
  assert.match(out, /keySplines="0.4 0 0.2 1"/);

  assert.throws(
    () => animateValue({ attributeName: 'opacity', from: 0, to: 1, dur: 0 }),
    RangeError
  );
  assert.throws(
    () => animateValue({ attributeName: 'opacity', from: Number.NaN, to: 1, dur: 0.5 }),
    RangeError
  );
  assert.throws(
    () => animateValue({ attributeName: 'opacity', from: 0, to: 1, dur: 0.5, ease: [-0.1, 0, 0.2, 1] }),
    RangeError
  );
  assert.throws(
    () => animateValue({ attributeName: 'opacity', from: 0, to: 1, dur: 0.5, ease: [0.4, 0, 1.2, 1] }),
    RangeError
  );
});

test('animateTransform validates keyTimes monotonicity, [0..1] endpoints, and ease segment count', () => {
  const out = animateTransform({
    type: 'scale',
    values: [1, 1.14, 1],
    times: [0, 0.45, 1],
    ease: [STANDARD, STANDARD],
    begin: 0.5,
    dur: 0.65,
  });
  assert.match(out, /values="1;1.14;1"/);
  assert.match(out, /keyTimes="0;0.45;1"/);

  // Non-monotonic keyTimes
  assert.throws(
    () =>
      animateTransform({
        type: 'scale',
        values: [1, 1.1, 1],
        times: [0, 0.8, 0.5],
        ease: [STANDARD, STANDARD],
        dur: 0.5,
      }),
    RangeError
  );
  // Mismatched values/times length
  assert.throws(
    () =>
      animateTransform({
        type: 'scale',
        values: [1, 1.1, 1],
        times: [0, 1],
        ease: [STANDARD, STANDARD],
        dur: 0.5,
      }),
    RangeError
  );
  // Mismatched ease segment count
  assert.throws(
    () =>
      animateTransform({
        type: 'scale',
        values: [1, 1.1, 1],
        times: [0, 0.5, 1],
        ease: [STANDARD],
        dur: 0.5,
      }),
    RangeError
  );
  // keyTimes must start at 0 and end at 1
  assert.throws(
    () =>
      animateTransform({
        type: 'scale',
        values: [1, 1.1],
        times: [0.1, 1],
        ease: [STANDARD],
        dur: 0.5,
      }),
    RangeError
  );
});

test('formatSplines rejects sparse ease holes instead of skipping them', () => {
  assert.throws(
    () =>
      animateTransform({
        type: 'scale',
        values: [1, 1.1],
        times: [0, 1],
        ease: new Array<CubicBezier>(1),
        dur: 0.5,
      }),
    RangeError
  );
});

test('animateTransform rejects sparse keyframe values instead of skipping them', () => {
  assert.throws(
    () =>
      animateTransform({
        type: 'scale',
        values: new Array<number | string>(3),
        times: [0, 0.5, 1],
        ease: [STANDARD, STANDARD],
        dur: 0.5,
      }),
    RangeError
  );
});

test('animateMotion defaults to one STANDARD spline per segment', () => {
  const out = animateMotion({
    path: 'M 0 0 L 10 10',
    dur: 0.5,
    keyPoints: [0, 0.5, 1],
    times: [0, 0.5, 1],
  });
  assert.match(out, /keySplines="0\.4 0 0\.2 1;0\.4 0 0\.2 1"/);

  const single = animateMotion({ path: 'M 0 0 L 10 10', dur: 0.5, ease: STANDARD });
  assert.match(single, /keySplines="0\.4 0 0\.2 1"/);

  // An explicitly passed single ease still has to cover every segment.
  assert.throws(
    () =>
      animateMotion({
        path: 'M 0 0 L 10 10',
        dur: 0.5,
        keyPoints: [0, 0.5, 1],
        times: [0, 0.5, 1],
        ease: STANDARD,
      }),
    RangeError
  );
});

test('animateMotion keeps small positive durations exact', () => {
  const out = animateMotion({ path: 'M 0 0 L 10 10', dur: 0.004 });
  assert.match(out, /dur="0\.004s"/);
});

test('emitters reject extra attrs that collide with attributes they write', () => {
  assert.throws(
    () => animateValue({ attributeName: 'opacity', from: 0, to: 1, dur: 0.5, attrs: { dur: '1s' } }),
    RangeError
  );
  assert.throws(
    () =>
      animateTransform({
        type: 'translate',
        from: '0 0',
        to: '1 1',
        dur: 0.5,
        attrs: { from: '0 0' },
      }),
    RangeError
  );
  assert.throws(
    () => animateMotion({ path: 'M 0 0 L 1 1', dur: 0.5, attrs: { path: 'M 0 0' } }),
    RangeError
  );
  assert.doesNotThrow(() =>
    animateMotion({ path: 'M 0 0 L 1 1', dur: 0.5, attrs: { 'data-mem-end': 'end' } })
  );
});

test('animateMotion validates path strings and keyPoints', () => {
  const out = animateMotion({
    path: 'M 0 0 L 100 50',
    begin: 0.2,
    dur: 0.8,
    attrs: { 'data-mem-end': 'end' },
  });
  assert.match(out, /data-mem-end="end"/);
  assert.match(out, /path="M 0 0 L 100 50"/);

  assert.throws(() => animateMotion({ path: 'M 0 NaN L 10 20', dur: 0.5 }), RangeError);
  assert.throws(() => animateMotion({ path: 'M 0 undefined L 10 20', dur: 0.5 }), RangeError);
  assert.throws(() => animateMotion({ path: '', dur: 0.5 }), RangeError);
  assert.throws(
    () => animateMotion({ path: 'M 0 0 L 10 10', dur: 0.5, keyPoints: [0, 1.5], times: [0, 1] }),
    RangeError
  );
});

test('flight emits trail + token with preserved data-mem-end attribute', () => {
  const out = flight({
    path: 'M 10 20 C 10 50, 80 50, 80 90',
    begin: 0.5,
    dur: 0.85,
    fadeIn: 0.1,
    hideAt: 1.4,
    dataMemEnd: 'start',
    token: '<rect x="-20" y="-14" width="40" height="28"/>',
    trail: { color: '#4fc3f7', width: 2.4, opacity: 0.5 },
  });
  assert.match(out, /<path data-mem-end="start" d="M 10 20/);
  assert.match(out, /<animateMotion data-mem-end="start" begin="0.5s" dur="0.85s"/);
  assert.throws(
    () =>
      flight({
        path: 'M 10 NaN L 20 20',
        begin: 0.5,
        dur: 0.85,
        token: '<circle r="5"/>',
      }),
    RangeError
  );
});
