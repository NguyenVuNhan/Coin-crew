import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fieldBoxTop, revealField } from '../keepFocusedFieldVisible';

function rect(top: number, bottom: number): DOMRect {
  return {
    top,
    bottom,
    left: 0,
    right: 200,
    width: 200,
    height: bottom - top,
    x: 0,
    y: top,
    toJSON: () => ({}),
  };
}

function stubVisualViewport(height: number, offsetTop = 0) {
  vi.stubGlobal('visualViewport', { height, offsetTop });
}

describe('fieldBoxTop', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('returns the label top when an associated label sits up to 96px above the input', () => {
    const label = document.createElement('label');
    label.htmlFor = 'amount';
    const input = document.createElement('input');
    input.id = 'amount';
    document.body.append(label, input);

    label.getBoundingClientRect = () => rect(104, 124);
    input.getBoundingClientRect = () => rect(200, 244);

    expect(fieldBoxTop(input)).toBe(104);
  });

  it('returns the input top when the associated label is more than 96px above it', () => {
    const label = document.createElement('label');
    label.htmlFor = 'amount';
    const input = document.createElement('input');
    input.id = 'amount';
    document.body.append(label, input);

    label.getBoundingClientRect = () => rect(103, 123);
    input.getBoundingClientRect = () => rect(200, 244);

    expect(fieldBoxTop(input)).toBe(200);
  });

  it('returns the input top when the associated label sits beside it', () => {
    const label = document.createElement('label');
    label.htmlFor = 'amount';
    const input = document.createElement('input');
    input.id = 'amount';
    document.body.append(label, input);

    label.getBoundingClientRect = () => rect(200, 224);
    input.getBoundingClientRect = () => rect(200, 244);

    expect(fieldBoxTop(input)).toBe(200);
  });
});

describe('revealField', () => {
  beforeEach(() => {
    stubVisualViewport(340, 0);
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  it('scrolls the field into view when it is below the visible area', () => {
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.getBoundingClientRect = () => rect(360, 400);
    const scrollIntoView = vi.fn();
    input.scrollIntoView = scrollIntoView;

    expect(revealField(input)).toBe(true);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start', inline: 'nearest' });
  });

  it('returns false and does not scroll when the field is fully visible', () => {
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.getBoundingClientRect = () => rect(100, 140);
    const scrollIntoView = vi.fn();
    input.scrollIntoView = scrollIntoView;

    expect(revealField(input)).toBe(false);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('returns false and does not scroll for a field inside a dialog', () => {
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    const input = document.createElement('input');
    dialog.appendChild(input);
    document.body.appendChild(dialog);
    input.getBoundingClientRect = () => rect(360, 400);
    const scrollIntoView = vi.fn();
    input.scrollIntoView = scrollIntoView;

    expect(revealField(input)).toBe(false);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('reveals a visible combobox when there is less than 180px under it', () => {
    const input = document.createElement('input');
    input.setAttribute('role', 'combobox');
    document.body.appendChild(input);
    input.getBoundingClientRect = () => rect(160, 200);
    const scrollIntoView = vi.fn();
    input.scrollIntoView = scrollIntoView;

    expect(revealField(input)).toBe(true);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start', inline: 'nearest' });
  });
});
