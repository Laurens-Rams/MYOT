export const $ = (selector, scope = document) => scope.querySelector(selector);
export const clamp = (x, low, high) => Math.max(low, Math.min(high, x));
export const dbm = (value) =>
  Number.isFinite(value) ? value.toFixed(0).replace("-", "−") + " dBm" : "—";
export const number = (value, digits = 2) =>
  Number.isFinite(value) ? value.toFixed(digits) : "—";
export function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (key.startsWith("on") && typeof value === "function")
      node.addEventListener(key.slice(2), value);
    else if (key === "class") node.className = value;
    else if (key === "checked" || key === "disabled")
      node[key] = Boolean(value);
    else if (value !== null && value !== undefined)
      node.setAttribute(key, String(value));
  }
  for (const child of children.flat())
    if (child !== null && child !== undefined)
      node.append(
        child instanceof Node ? child : document.createTextNode(String(child)),
      );
  return node;
}
