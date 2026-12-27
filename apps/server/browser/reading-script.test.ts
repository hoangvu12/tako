import { expect, it } from "vite-plus/test";

import { onlyReads } from "./reading-script.ts";

it.each([
  "document.title", "location.href", "document.querySelector('[name=q]').value", "() => document.body.innerText.slice(0, 2000)",
  "const rows = document.querySelectorAll('tr'); JSON.stringify([...rows].map((row) => row.innerText.trim()))",
  "Array.from(document.querySelectorAll('a'), (a) => a.href).filter(Boolean).join(',')", "Array.from(document.images).map(i => i.src)", "return document.querySelectorAll('.item').length > 3",
  "document.body.innerText.replace(/\\s+/g, ' ')",
])("only reads: %s", (script) => { expect(onlyReads(script)).toBe(true); });

it.each([
  "document.querySelector('#pay').click()", "document.forms[0].submit()", "location.href = '/pay'", "document.title = 'x'", "fetch('/pay')", "pay()", "[1].map(pay)", "Array.from([1], pay)", "'a'.replace(/a/, pay)", "pay`now`", "window['pay']()",
  "(el.click)()", "pay?.()", "new Image().src", "`${{ toString: pay }}`", "\\u0070ay()", "[1].map((x) => pay(x))", "/\"/;pay();/\"/", "i++", "delete window.name", "async () => { await 1 }", "document.querySelector('a')['cl' + 'ick']()",
])("does more: %s", (script) => { expect(onlyReads(script)).toBe(false); });
