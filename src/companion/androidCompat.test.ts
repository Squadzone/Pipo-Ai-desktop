import test from 'node:test';
import assert from 'node:assert/strict';
import { unwrapCssLayers } from './androidCompat';

test('unwrapCssLayers strips layer statements and unwraps nested @layer blocks in source order', () => {
  const input =
    '@layer theme, base, utilities;' +
    '@layer theme{:root{--color-bg:#050608}}@layer base{body{margin:0}}' +
    '@layer utilities{.flex{display:flex}@media (min-width:640px){.sm\\:p-5{padding:1.25rem}}}';

  const output = unwrapCssLayers(input);

  assert.equal(output.includes('@layer'), false);
  assert.ok(output.includes(':root{--color-bg:#050608}'));
  assert.ok(output.includes('body{margin:0}'));
  assert.ok(output.includes('.flex{display:flex}@media (min-width:640px){.sm\\:p-5{padding:1.25rem}}'));
  assert.ok(output.indexOf('body{margin:0}') < output.indexOf('.flex{display:flex}'));
});

test('unwrapCssLayers preserves braces inside quoted SVG data URLs and @supports fallbacks', () => {
  const input =
    '@layer utilities{.grain{background-image:url("data:image/svg+xml,{test}")}' +
    '.bg-black\\/65{background-color:#000000a6}@supports (color:color-mix(in lab, red, red)){.bg-black\\/65{background-color:color-mix(in oklab,#000 65%,transparent)}}}';

  const output = unwrapCssLayers(input);

  assert.equal(output.includes('@layer'), false);
  assert.ok(output.includes('url("data:image/svg+xml,{test}")'));
  assert.ok(output.includes('background-color:#000000a6'));
  assert.ok(output.includes('@supports (color:color-mix(in lab, red, red))'));
});
