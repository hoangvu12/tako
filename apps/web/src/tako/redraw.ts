const SVG = "http://www.w3.org/2000/svg";

function sameShape(drawn: Element, next: Element): boolean {
  if (drawn.localName !== next.localName || drawn.attributes.length !== next.attributes.length || drawn.childNodes.length !== next.childNodes.length) return false;
  for (let i = 0; i < next.attributes.length; i += 1) if (drawn.attributes[i]!.name !== next.attributes[i]!.name) return false;
  return true;
}

function carryAttributes(drawn: Element, next: Element): void {
  for (let i = 0; i < next.attributes.length; i += 1) {
    const { name, value } = next.attributes[i]!;
    if (drawn.attributes[i]!.value !== value) drawn.setAttribute(name, value);
  }
}

function carryParts(drawn: Element, next: Element): void {
  const parts = [...drawn.childNodes], nextParts = [...next.childNodes];
  for (let i = 0; i < nextParts.length; i += 1) {
    const part = parts[i]!, nextPart = nextParts[i]!;
    if (part instanceof Element && nextPart instanceof Element && sameShape(part, nextPart)) {
      carryAttributes(part, nextPart);
      carryParts(part, nextPart);
    } else if (part.nodeType === Node.TEXT_NODE && nextPart.nodeType === Node.TEXT_NODE) {
      if (part.nodeValue !== nextPart.nodeValue) part.nodeValue = nextPart.nodeValue;
    } else part.replaceWith(nextPart);
  }
}

/** Leaves `node` holding exactly what `node.innerHTML = markup` would, changing only the attributes and parts that differ from what it holds. */
export function redraw(node: SVGGElement, markup: string): void {
  const next = document.createElementNS(SVG, "g");
  next.innerHTML = markup;
  if (node.childNodes.length === next.childNodes.length) carryParts(node, next);
  else node.innerHTML = markup;
}
