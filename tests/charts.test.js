import { test } from 'node:test';
import assert from 'node:assert/strict';
import { berChart, constellationChart, waveChart, spectrumChart } from '../src/charts.js';
import { esc,fmt } from '../src/utils.js';
import { simulate } from '../shared/dsp.js';
import { DEFAULT_CONFIG } from '../shared/model.js';
test('all dynamic text escapes script, attribute and entity characters',()=>{
  assert.equal(esc('<img src=x onerror="alert(1)">'), '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
  assert.equal(esc("'&"),'&#39;&amp;');assert.equal(esc(null),'');
});
test('number formatting handles signed amplitudes and tiny BER values',()=>{
  assert.equal(fmt(-2),'-2');assert.equal(fmt(0),'0');assert.equal(fmt(null),'—');
  assert.equal(fmt(0.000001),'1.00e-6');
});
test('charts render finite coordinates, escaped names and disconnected zero-error limits',()=>{
  const result=simulate({...DEFAULT_CONFIG,bits:10000});
  const html=berChart([{name:'<script>alert(1)</script>',points:result.points}]);
  assert.ok(!html.includes('<script>'));assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(!/NaN|Infinity/.test(html));
  const allZero=result.points.map(p=>({...p,errors:0,ber:0,theoretical:null}));
  assert.ok(!berChart([{name:'zero',points:allZero}]).includes('<polyline'));
  for(const chart of [constellationChart(result.diagnostics),waveChart(result.diagnostics),spectrumChart(result.diagnostics)]){
    assert.match(chart,/role="img"/);assert.ok(!/NaN|Infinity/.test(chart));
  }
});
