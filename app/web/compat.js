// Fill-ins for newer built-in functions that PDF.js uses. Each one is added
// only when the engine (Android System WebView) does not already have it, so
// the viewer also works on older WebView versions. Loaded first, in the page
// and in the PDF.js worker. Written in old JavaScript syntax on purpose.
(function (g) {
  "use strict";
  function def(obj, name, fn) {
    if (obj && typeof obj[name] !== "function") {
      try { Object.defineProperty(obj, name, { value: fn, writable: true, configurable: true }); } catch (e) {}
    }
  }
  def(Promise, "withResolvers", function () {
    var resolve, reject;
    var promise = new this(function (a, b) { resolve = a; reject = b; });
    return { promise: promise, resolve: resolve, reject: reject };
  });
  def(Promise, "try", function (fn) {
    var args = Array.prototype.slice.call(arguments, 1);
    return new this(function (resolve) { resolve(fn.apply(undefined, args)); });
  });
  def(Object, "hasOwn", function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); });
  function at(i) {
    var n = this.length; i = Math.trunc(i) || 0; if (i < 0) i += n;
    return i < 0 || i >= n ? undefined : this[i];
  }
  def(Array.prototype, "at", at);
  def(String.prototype, "at", at);
  def(g.Uint8Array && Object.getPrototypeOf(Uint8Array.prototype), "at", at);
  def(String.prototype, "replaceAll", function (s, r) {
    if (s instanceof RegExp) {
      if (!s.global) throw new TypeError("replaceAll must be called with a global RegExp");
      return this.replace(s, r);
    }
    s = String(s);
    return typeof r === "function" ? this.split(s).join("\u0000").replace(/\u0000/g, r) : this.split(s).join(r);
  });
  function findLast(fn, t) { for (var i = this.length - 1; i >= 0; i--) if (fn.call(t, this[i], i, this)) return this[i]; }
  function findLastIndex(fn, t) { for (var i = this.length - 1; i >= 0; i--) if (fn.call(t, this[i], i, this)) return i; return -1; }
  def(Array.prototype, "findLast", findLast);
  def(Array.prototype, "findLastIndex", findLastIndex);
  var TA = g.Uint8Array && Object.getPrototypeOf(Uint8Array.prototype);
  def(TA, "findLast", findLast);
  def(TA, "findLastIndex", findLastIndex);
  def(Array.prototype, "toSorted", function (f) { return this.slice().sort(f); });
  def(Array.prototype, "toReversed", function () { return this.slice().reverse(); });
  def(Array.prototype, "toSpliced", function () { var a = this.slice(); a.splice.apply(a, arguments); return a; });
  def(Array.prototype, "with", function (i, v) { var a = this.slice(); i = Math.trunc(i) || 0; if (i < 0) i += a.length; if (i < 0 || i >= a.length) throw new RangeError("Invalid index"); a[i] = v; return a; });
  def(TA, "toSorted", function (f) { return this.slice().sort(f); });
  def(TA, "toReversed", function () { return this.slice().reverse(); });
  def(Array.prototype, "flat", function (d) {
    d = d === undefined ? 1 : d;
    return (function f(a, d) { return a.reduce(function (r, x) { return Array.isArray(x) && d > 0 ? r.concat(f(x, d - 1)) : r.concat([x]); }, []); })(this, d);
  });
  def(Array.prototype, "flatMap", function (fn, t) { return this.map(fn, t).flat(1); });
  def(Array, "fromAsync", function (it) {
    return (async function () { var out = []; for await (var x of it) out.push(x); return out; })();
  });
  def(Math, "sumPrecise", function (it) { var s = 0; for (var x of it) s += x; return s; });
  [Map, WeakMap].forEach(function (C) {
    def(C.prototype, "getOrInsert", function (k, v) { if (!this.has(k)) this.set(k, v); return this.get(k); });
    def(C.prototype, "getOrInsertComputed", function (k, f) { if (!this.has(k)) this.set(k, f(k)); return this.get(k); });
  });
  def(g.URL, "canParse", function (u, b) { try { new URL(u, b); return true; } catch (e) { return false; } });
  def(g.URL, "parse", function (u, b) { try { return new URL(u, b); } catch (e) { return null; } });
  if (g.AbortSignal) {
    def(AbortSignal, "timeout", function (ms) { var c = new AbortController(); setTimeout(function () { c.abort(new Error("TimeoutError")); }, ms); return c.signal; });
    def(AbortSignal, "any", function (list) {
      var c = new AbortController();
      list = Array.prototype.slice.call(list);
      for (var i = 0; i < list.length; i++) {
        if (list[i].aborted) { c.abort(list[i].reason); break; }
        list[i].addEventListener("abort", (function (s) { return function () { c.abort(s.reason); }; })(list[i]), { once: true });
      }
      return c.signal;
    });
  }
  if (typeof g.structuredClone !== "function") {
    g.structuredClone = function (v) {
      var seen = new Map();
      return (function c(x) {
        if (x === null || typeof x !== "object") return x;
        if (seen.has(x)) return seen.get(x);
        var o;
        if (x instanceof Date) return new Date(x.getTime());
        if (x instanceof RegExp) return new RegExp(x.source, x.flags);
        if (x instanceof ArrayBuffer) return x.slice(0);
        if (ArrayBuffer.isView(x)) return new x.constructor(x.buffer.slice(x.byteOffset, x.byteOffset + x.byteLength));
        if (x instanceof Map) { o = new Map(); seen.set(x, o); x.forEach(function (val, k) { o.set(c(k), c(val)); }); return o; }
        if (x instanceof Set) { o = new Set(); seen.set(x, o); x.forEach(function (val) { o.add(c(val)); }); return o; }
        o = Array.isArray(x) ? [] : {}; seen.set(x, o);
        Object.keys(x).forEach(function (k) { o[k] = c(x[k]); });
        return o;
      })(v);
    };
  }
  var hex = function (b) { var s = ""; for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? "0" : "") + b[i].toString(16); return s; };
  def(g.Uint8Array && Uint8Array.prototype, "toHex", function () { return hex(this); });
  def(g.Uint8Array && Uint8Array.prototype, "toBase64", function () {
    var s = ""; for (var i = 0; i < this.length; i++) s += String.fromCharCode(this[i]); return btoa(s);
  });
  def(g.Uint8Array, "fromBase64", function (str) {
    var s = atob(str), a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a;
  });
  def(g.Uint8Array, "fromHex", function (h) {
    var a = new Uint8Array(h.length >> 1); for (var i = 0; i < a.length; i++) a[i] = parseInt(h.substr(i * 2, 2), 16); return a;
  });
  def(Set.prototype, "union", function (o) { var s = new Set(this); var it = o.keys(); for (var r = it.next(); !r.done; r = it.next()) s.add(r.value); return s; });
  def(Set.prototype, "intersection", function (o) { var s = new Set(); this.forEach(function (x) { if (o.has(x)) s.add(x); }); return s; });
  def(Set.prototype, "difference", function (o) { var s = new Set(); this.forEach(function (x) { if (!o.has(x)) s.add(x); }); return s; });
  def(Set.prototype, "isSubsetOf", function (o) { var ok = true; this.forEach(function (x) { if (!o.has(x)) ok = false; }); return ok; });
})(typeof globalThis !== "undefined" ? globalThis : self);
