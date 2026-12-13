// node explore.mjs <url> <shot> [js-steps-file] — open, optionally run steps, print visible text + inputs/buttons
import fs from 'node:fs';
import { launch } from './cdp.mjs';
const [url, shot, stepsFile] = process.argv.slice(2);
const { page, close } = await launch(9342);
try {
  await page.viewport(1280, 900);
  await page.goto(url); await page.sleep(2500);
  if (stepsFile) {
    const steps = (await import(stepsFile)).default;
    for (const s of steps) { const r = await page.eval(s.js); if (s.wait) await page.sleep(s.wait); if (r !== undefined) console.log('step:', JSON.stringify(r).slice(0, 300)); }
  }
  console.log(await page.eval(`document.body.innerText.slice(0, 2500)`));
  console.log(await page.eval(`JSON.stringify([...document.querySelectorAll('input,select,button,textarea')].map(e=>[e.tagName,e.type,e.placeholder||e.innerText||e.value].join('|')))`));
  await page.shot(shot);
  console.log('console:', page.console.slice(0, 12));
} finally { await close(); }
