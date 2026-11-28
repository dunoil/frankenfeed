import { describe, it, expect } from 'vitest';
import { parseXml, kid, kids, kidText, decodeEntities } from '../src/server/xml.ts';

describe('xml parser', () => {
  it('parses nested elements, attributes, CDATA, comments and self-closing tags', () => {
    const doc = parseXml(`<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "boom">]><!-- c --><r a="1 &amp; 2"><b>t&lt;1</b><c><![CDATA[<raw>]]></c><d x='y'/><b>two</b></r>`);
    const r = kid(doc, 'r')!;
    expect(r.attrs.a).toBe('1 & 2');
    expect(kids(r, 'b').map((b) => b.text)).toEqual(['t<1', 'two']);
    expect(kidText(r, 'c')).toBe('<raw>');
    expect(kid(r, 'd')!.attrs.x).toBe('y');
  });

  it('does not expand custom entities', () => {
    expect(decodeEntities('&a; &amp; &#65; &#x42; &bogus;')).toBe('&a; & A B &bogus;');
  });

  it('tolerates attribute values containing ">"', () => {
    const r = kid(parseXml('<r><l href="a>b"/><t>x</t></r>'), 'r')!;
    expect(kid(r, 'l')!.attrs.href).toBe('a>b');
    expect(kidText(r, 't')).toBe('x');
  });
});
