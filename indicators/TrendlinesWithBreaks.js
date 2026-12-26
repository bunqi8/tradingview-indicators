({
    name: "Trendlines with Breaks",
    metainfo: {
        _metainfoVersion: 52,
        isTVScript: false,
        is_hidden_study: false,
        is_price_study: true,
        isCustomIndicator: true,
        format: { precision: 2, type: "price" },
        id: "TrendlinesWithBreaks@tv-basicstudies-1",
        scriptIdPart: "",
        name: "Trendlines with Breaks",
        description: "Trendlines with Breaks",
        shortDescription: "Trendlines with Breaks",
        defaults: {
            styles: {
                plot_up_break: {
                    plottype: "shape_label_up",
                    location: "Absolute",
                    color: "#089981",
                    textColor: "#FFFFFF",
                    size: "tiny",
                    text: "B",
                    visible: true
                },
                plot_dn_break: {
                    plottype: "shape_label_down",
                    location: "Absolute",
                    color: "#F23645",
                    textColor: "#FFFFFF",
                    size: "tiny",
                    text: "B",
                    visible: true
                },
                plot_dummy: {
                    plottype: 0,
                    linewidth: 1,
                    color: "#089981",
                    transparency: 100,
                    trackPrice: false,
                    visible: true
                }
            },
            inputs: {
                in_length: 14,
                in_mult: 1.0,
                in_calcMethod: "Atr",
                in_backpaint: true,
                in_showExt: true,
                in_upColor: "#089981",
                in_dnColor: "#F23645",
                in_showBreaks: false,
                in_showConfirmTail: true
            }
        },
        inputs: [
            { id: "in_length", name: "Swing Detection Lookback", defval: 14, type: "integer", min: 1, max: 2000 },
            { id: "in_mult", name: "Slope", defval: 1.0, type: "float", min: 0.0, max: 100.0, step: 0.1 },
            { id: "in_calcMethod", name: "Slope Calculation Method", defval: "Atr", type: "text", options: ["Atr", "Stdev", "Linreg"] },
            { id: "in_backpaint", name: "Backpainting", defval: true, type: "bool", tooltip: "Backpainting offset displayed elements in the past. Disable backpainting to see real time information returned by the indicator." },
            { id: "in_showExt", name: "Show Extended Lines", defval: true, type: "bool" },
            { id: "in_upColor", name: "Up Trendline Color", defval: "#089981", type: "text" },
            { id: "in_dnColor", name: "Down Trendline Color", defval: "#F23645", type: "text" },
            { id: "in_showBreaks", name: "Show Breakout Labels (B)", defval: false, type: "bool" },
            { id: "in_showConfirmTail", name: "Show Unconfirmed Dashed Tail", defval: true, type: "bool", tooltip: "Draw dashed tail from pivot to confirm bar with a live confirmation dot (●) so you can see exactly when each trendline became live." }
        ],
        plots: [
            { id: "plot_up_break", type: "shapes" },
            { id: "plot_dn_break", type: "shapes" },
            { id: "plot_dummy", type: "line" }
        ],
        styles: {
            plot_up_break: { title: "Upper Break", isHidden: false, size: "tiny", text: "B" },
            plot_dn_break: { title: "Lower Break", isHidden: false, size: "tiny", text: "B" },
            plot_dummy: { title: "Keep Alive", isHidden: true, histogramBase: 0 }
        }
    },
    constructor: function () {
        var MAX_TWB_PIVOTS = 100000;
        var DRAW_CAPS = { lines: 200000, labels: 100000 };

        function hexToRgba(hex, alpha) {
            var s = String(hex || "").trim();
            var m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
            if (!m) return s || ("rgba(128,128,128," + alpha + ")");
            var h = m[1];
            if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
            return "rgba(" + parseInt(h.slice(0, 2), 16) + "," + parseInt(h.slice(2, 4), 16) + "," + parseInt(h.slice(4, 6), 16) + "," + alpha + ")";
        }

        this._resetState = function () {
            this._twbBars = [];
            this._twbUpper = [];
            this._twbLower = [];
            this._twbUpperSlope = 0;
            this._twbLowerSlope = 0;
            this._twbUpperVal = 0;
            this._twbLowerVal = 0;
            this._twbUpos = 0;
            this._twbDnos = 0;
            this._twbHasPH = false;
            this._twbHasPL = false;
            this._twbLastBarIdx = -1;
            this._twbLastTimeSec = NaN;
            this._twbDtEst = 300;
            this._twbDtSamples = [];
            this._twbLastRenderKey = "";
        };

        this._medianDt = function () {
            var arr = this._twbDtSamples;
            if (!arr || !arr.length) return this._twbDtEst > 0 ? this._twbDtEst : 300;
            var s = arr.slice().sort(function (a, b) { return a - b; });
            var m = s.length >> 1;
            var med = (s.length & 1) ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
            return med > 0 ? med : (this._twbDtEst > 0 ? this._twbDtEst : 300);
        };

        this.getChart = function () {
            if (typeof window === "undefined") return null;
            if (window.tvWidget) {
                if (typeof window.tvWidget.activeChart === "function") return window.tvWidget.activeChart();
                if (typeof window.tvWidget.chart === "function") return window.tvWidget.chart();
            }
            return null;
        };

        this.init = function (ctx, get_input) {
            this._context = ctx;
            this._input = get_input;
            this._isDestroyed = false;
            if (this._renderTimer) { clearTimeout(this._renderTimer); this._renderTimer = null; }
            this._resetState();
            try {
                var ch = this.getChart();
                if (typeof window !== "undefined" && window.TVStudyDraw) {
                    if (typeof window.TVStudyDraw.registerStudyMeta === "function") {
                        window.TVStudyDraw.registerStudyMeta(this, { name: "Trendlines with Breaks" });
                    }
                    if (ch && typeof window.TVStudyDraw.beginGeneration === "function") {
                        window.TVStudyDraw.beginGeneration(this, ch);
                    }
                }
            } catch (_) {}
        };

        this.destroy = function () {
            this._isDestroyed = true;
            if (this._renderTimer) { clearTimeout(this._renderTimer); this._renderTimer = null; }
            this._twbBars = [];
            this._twbUpper = [];
            this._twbLower = [];
            if (typeof window !== "undefined" && window.TVStudyDraw && typeof window.TVStudyDraw.destroyInstance === "function") {
                try { window.TVStudyDraw.destroyInstance(this); } catch (_) {}
            }
        };

        this.renderDrawings = function () {
            if (this._isDestroyed || typeof window === "undefined" || !window.TVStudyDraw || typeof window.TVStudyDraw.syncScene !== "function") return;
            var ch = this.getChart();
            if (!ch) return;

            var upColor = this._cfg_upColor || "#089981";
            var dnColor = this._cfg_dnColor || "#F23645";
            var upTailColor = hexToRgba(upColor, 0.55);
            var dnTailColor = hexToRgba(dnColor, 0.55);
            var showExt = this._cfg_showExt !== false;
            var backpaint = this._cfg_backpaint !== false;
            var showConfirmTail = this._cfg_showConfirmTail !== false;
            var len = this._cfg_length || 14;
            var dt = this._medianDt ? this._medianDt() : (this._twbDtEst > 0 ? this._twbDtEst : 300);
            var curIdx = this._twbLastBarIdx;
            var curTimeSec = Number.isFinite(this._twbLastTimeSec) ? this._twbLastTimeSec : 0;
            if (!curTimeSec) return;

            var lines = [];
            var labels = [];

            function pushTrendSegment(pTime, pPrice, cTime, cBar, pBar, endT, endP, slope, isUpper, color, tailColor, tagText) {
                if (backpaint && showConfirmTail && cTime > pTime && cBar > pBar) {
                    var cPrice = isUpper ? (pPrice - slope * (cBar - pBar)) : (pPrice + slope * (cBar - pBar));
                    if (endT > cTime) {
                        lines.push({ t1: pTime, p1: pPrice, t2: cTime, p2: cPrice, color: tailColor, width: 1, style: "dashed" });
                        lines.push({ t1: cTime, p1: cPrice, t2: endT, p2: endP, color: color, width: 1.5, style: "solid" });
                    } else {
                        lines.push({ t1: pTime, p1: pPrice, t2: endT, p2: endP, color: tailColor, width: 1, style: "dashed" });
                    }
                    labels.push({ t: cTime, price: cPrice, text: "●", color: color, size: 8, style: "none", tooltip: tagText + " live @ " + cPrice.toFixed(2) });
                } else {
                    lines.push({ t1: pTime, p1: pPrice, t2: endT, p2: endP, color: color, width: 1.5, style: "solid" });
                }
            }

            var uPivs = this._twbUpper || [];
            for (var i = 0; i < uPivs.length; i++) {
                var ph = uPivs[i];
                var isLast = i === uPivs.length - 1;
                var startBar = backpaint ? ph.pivotBar : ph.confirmBar;
                var startTime = backpaint ? ph.pivotTime : ph.confirmTime;
                var startPrice = backpaint ? ph.price : (ph.price - ph.slope * len);
                if (!startTime) continue;

                var endBar, endTime;
                if (!isLast) {
                    var nPH = uPivs[i + 1];
                    var nStartBar = backpaint ? nPH.pivotBar : nPH.confirmBar;
                    var nStartTime = backpaint ? nPH.pivotTime : nPH.confirmTime;
                    endBar = Math.max(startBar, nStartBar - 1);
                    endTime = Math.max(startTime + dt, nStartTime - dt);
                } else {
                    endBar = Math.max(startBar, curIdx);
                    endTime = Math.max(startTime, curTimeSec);
                }
                if (endTime <= startTime) endTime = startTime + dt;
                var endPrice = startPrice - ph.slope * Math.max(1, endBar - startBar);
                pushTrendSegment(startTime, startPrice, ph.confirmTime || 0, ph.confirmBar || 0, ph.pivotBar, endTime, endPrice, ph.slope, true, upColor, upTailColor, "Green TL");
                if (isLast && showExt) {
                    lines.push({ atLast1: true, off1: 0, p1: endPrice, atLast2: true, off2: 24, p2: endPrice - ph.slope * 24, extend: "right", color: hexToRgba(upColor, 0.75), width: 1, style: "dashed" });
                }
            }

            var lPivs = this._twbLower || [];
            for (var j = 0; j < lPivs.length; j++) {
                var pl = lPivs[j];
                var isLastL = j === lPivs.length - 1;
                var lStartBar = backpaint ? pl.pivotBar : pl.confirmBar;
                var lStartTime = backpaint ? pl.pivotTime : pl.confirmTime;
                var lStartPrice = backpaint ? pl.price : (pl.price + pl.slope * len);
                if (!lStartTime) continue;

                var lEndBar, lEndTime;
                if (!isLastL) {
                    var nPL = lPivs[j + 1];
                    var nLStartBar = backpaint ? nPL.pivotBar : nPL.confirmBar;
                    var nLStartTime = backpaint ? nPL.pivotTime : nPL.confirmTime;
                    lEndBar = Math.max(lStartBar, nLStartBar - 1);
                    lEndTime = Math.max(lStartTime + dt, nLStartTime - dt);
                } else {
                    lEndBar = Math.max(lStartBar, curIdx);
                    lEndTime = Math.max(lStartTime, curTimeSec);
                }
                if (lEndTime <= lStartTime) lEndTime = lStartTime + dt;
                var lEndPrice = lStartPrice + pl.slope * Math.max(1, lEndBar - lStartBar);
                pushTrendSegment(lStartTime, lStartPrice, pl.confirmTime || 0, pl.confirmBar || 0, pl.pivotBar, lEndTime, lEndPrice, pl.slope, false, dnColor, dnTailColor, "Red TL");
                if (isLastL && showExt) {
                    lines.push({ atLast1: true, off1: 0, p1: lEndPrice, atLast2: true, off2: 24, p2: lEndPrice + pl.slope * 24, extend: "right", color: hexToRgba(dnColor, 0.75), width: 1, style: "dashed" });
                }
            }

            try {
                window.TVStudyDraw.syncScene(this, ch, { lines: lines, labels: labels }, { name: "Trendlines with Breaks", caps: DRAW_CAPS });
            } catch (_) {}
        };

        this.main = function (ctx, get_input) {
            this._context = ctx || this._context;
            this._input = get_input || this._input;

            var in_length = 14, in_mult = 1.0, in_calcMethod = "Atr";
            var in_backpaint = true, in_showExt = true, in_upColor = "#089981", in_dnColor = "#F23645", in_showBreaks = false, in_showConfirmTail = true;
            if (typeof this._input === "function") {
                var v0 = this._input(0); if (v0 !== undefined) in_length = Math.max(1, Math.round(Number(v0)));
                var v1 = this._input(1); if (v1 !== undefined) in_mult = Math.max(0, Number(v1));
                var v2 = this._input(2); if (v2 !== undefined) in_calcMethod = String(v2);
                var v3 = this._input(3); if (v3 !== undefined) in_backpaint = Boolean(v3);
                var v4 = this._input(4); if (v4 !== undefined) in_showExt = Boolean(v4);
                var v5 = this._input(5); if (v5 !== undefined) in_upColor = String(v5);
                var v6 = this._input(6); if (v6 !== undefined) in_dnColor = String(v6);
                var v7 = this._input(7); if (v7 !== undefined) in_showBreaks = v7 === true;
                var v8 = this._input(8); if (v8 !== undefined) in_showConfirmTail = Boolean(v8);
            }
            this._cfg_length = in_length;
            this._cfg_mult = in_mult;
            this._cfg_calcMethod = in_calcMethod;
            this._cfg_backpaint = in_backpaint;
            this._cfg_showExt = in_showExt;
            this._cfg_upColor = in_upColor;
            this._cfg_dnColor = in_dnColor;
            this._cfg_showConfirmTail = in_showConfirmTail;

            var bar_index = PineJS.Std.n(this._context);
            var open = PineJS.Std.open(this._context);
            var high = PineJS.Std.high(this._context);
            var low = PineJS.Std.low(this._context);
            var close = PineJS.Std.close(this._context);
            var rawTs = PineJS.Std.time(this._context);
            var timeSec = rawTs > 1e11 ? Math.floor(rawTs / 1000) : Math.floor(rawTs || 0);
            if (!Number.isFinite(open) || !Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close)) {
                return [NaN, NaN, NaN];
            }

            if (!this._twbBars || bar_index === 0 || (Number.isFinite(this._twbLastTimeSec) && timeSec < this._twbLastTimeSec)) {
                this._resetState();
            }

            // Rewind/intrabar rollback
            if (this._twbBars.length > 0 && bar_index <= this._twbBars[this._twbBars.length - 1].idx) {
                while (this._twbBars.length > 0 && this._twbBars[this._twbBars.length - 1].idx >= bar_index) this._twbBars.pop();
                while (this._twbUpper.length > 0 && this._twbUpper[this._twbUpper.length - 1].confirmBar >= bar_index) this._twbUpper.pop();
                while (this._twbLower.length > 0 && this._twbLower[this._twbLower.length - 1].confirmBar >= bar_index) this._twbLower.pop();
            }

            var prevBar = this._twbBars.length > 0 ? this._twbBars[this._twbBars.length - 1] : null;
            if (prevBar && timeSec > prevBar.timeSec) {
                var diff = timeSec - prevBar.timeSec;
                if (diff > 0 && diff < 86400 * 35) {
                    if (!this._twbDtSamples) this._twbDtSamples = [];
                    this._twbDtSamples.push(diff);
                    if (this._twbDtSamples.length > 32) this._twbDtSamples.shift();
                    this._twbDtEst = this._medianDt();
                }
            }
            var tr = prevBar ? Math.max(high - low, Math.abs(high - prevBar.close), Math.abs(low - prevBar.close)) : (high - low);
            var currentAtr = (prevBar && Number.isFinite(prevBar.atr)) ? ((prevBar.atr * (in_length - 1) + tr) / in_length) : tr;
            this._twbBars.push({ idx: bar_index, open: open, high: high, low: low, close: close, timeSec: timeSec, atr: currentAtr });
            var maxKeep = Math.max(400, in_length * 4 + 40);
            if (this._twbBars.length > maxKeep) this._twbBars.splice(0, this._twbBars.length - maxKeep);
            var baseIdx = this._twbBars[0].idx;
            var selfBars = this._twbBars;
            var barAt = function (idx) {
                var off = idx - baseIdx;
                return (off >= 0 && off < selfBars.length) ? selfBars[off] : null;
            };
            this._twbLastBarIdx = bar_index;
            this._twbLastTimeSec = timeSec;

            var slope = (currentAtr / in_length) * in_mult;
            var method = in_calcMethod.toLowerCase();
            if (method === "stdev" && this._twbBars.length >= in_length) {
                var sumC = 0, sk = bar_index - in_length + 1;
                for (var k1 = sk; k1 <= bar_index; k1++) sumC += (barAt(k1) || selfBars[selfBars.length - 1]).close;
                var meanC = sumC / in_length, sumSq = 0;
                for (var k2 = sk; k2 <= bar_index; k2++) {
                    var dc = (barAt(k2) || selfBars[selfBars.length - 1]).close - meanC;
                    sumSq += dc * dc;
                }
                slope = (Math.sqrt(sumSq / in_length) / in_length) * in_mult;
            } else if (method === "linreg" && this._twbBars.length >= in_length) {
                var sumSN = 0, sumS = 0, sumN = 0, lk = bar_index - in_length + 1;
                for (var k3 = lk; k3 <= bar_index; k3++) {
                    var cv = (barAt(k3) || selfBars[selfBars.length - 1]).close;
                    sumSN += cv * k3; sumS += cv; sumN += k3;
                }
                var varN = (in_length * in_length - 1) / 12;
                slope = varN > 0 ? (Math.abs((sumSN / in_length) - (sumS / in_length) * (sumN / in_length)) / varN / 2 * in_mult) : 0;
            }

            var ph = NaN, pl = NaN;
            if (bar_index >= 2 * in_length) {
                var p = bar_index - in_length;
                var pBar = barAt(p);
                if (pBar) {
                    var candHigh = pBar.high, isPH = true;
                    for (var h1 = p - in_length; h1 < p; h1++) {
                        var bh1 = barAt(h1);
                        if (!bh1 || bh1.high > candHigh) { isPH = false; break; }
                    }
                    if (isPH) {
                        for (var h2 = p + 1; h2 <= bar_index; h2++) {
                            var bh2 = barAt(h2);
                            if (!bh2 || bh2.high >= candHigh) { isPH = false; break; }
                        }
                    }
                    if (isPH) {
                        ph = candHigh;
                        this._twbHasPH = true;
                        this._twbUpper.push({ pivotBar: p, confirmBar: bar_index, pivotTime: pBar.timeSec, confirmTime: timeSec, price: candHigh, slope: slope });
                        if (this._twbUpper.length > MAX_TWB_PIVOTS) this._twbUpper.shift();
                    }

                    var candLow = pBar.low, isPL = true;
                    for (var l1 = p - in_length; l1 < p; l1++) {
                        var bl1 = barAt(l1);
                        if (!bl1 || bl1.low < candLow) { isPL = false; break; }
                    }
                    if (isPL) {
                        for (var l2 = p + 1; l2 <= bar_index; l2++) {
                            var bl2 = barAt(l2);
                            if (!bl2 || bl2.low <= candLow) { isPL = false; break; }
                        }
                    }
                    if (isPL) {
                        pl = candLow;
                        this._twbHasPL = true;
                        this._twbLower.push({ pivotBar: p, confirmBar: bar_index, pivotTime: pBar.timeSec, confirmTime: timeSec, price: candLow, slope: slope });
                        if (this._twbLower.length > MAX_TWB_PIVOTS) this._twbLower.shift();
                    }
                }
            }

            if (!isNaN(ph)) this._twbUpperSlope = slope;
            if (!isNaN(pl)) this._twbLowerSlope = slope;
            this._twbUpperVal = !isNaN(ph) ? ph : (this._twbUpperVal - this._twbUpperSlope);
            this._twbLowerVal = !isNaN(pl) ? pl : (this._twbLowerVal + this._twbLowerSlope);

            var prevUp = this._twbUpos, prevDn = this._twbDnos;
            if (!isNaN(ph)) this._twbUpos = 0;
            else if (this._twbHasPH && close > (this._twbUpperVal - this._twbUpperSlope * in_length)) this._twbUpos = 1;
            if (!isNaN(pl)) this._twbDnos = 0;
            else if (this._twbHasPL && close < (this._twbLowerVal + this._twbLowerSlope * in_length)) this._twbDnos = 1;

            var rKey = this._twbUpper.length + "|" + this._twbLower.length + "|" + bar_index + "|" + in_backpaint + "|" + in_showExt + "|" + in_showConfirmTail + "|" + in_upColor + "|" + in_dnColor;
            if (rKey !== this._twbLastRenderKey && typeof setTimeout !== "undefined") {
                this._twbLastRenderKey = rKey;
                if (this._renderTimer) clearTimeout(this._renderTimer);
                var self = this;
                this._renderTimer = setTimeout(function () {
                    self._renderTimer = null;
                    if (!self._isDestroyed) self.renderDrawings();
                }, 60);
            }

            var upBreak = (in_showBreaks && this._twbHasPH && this._twbUpos > prevUp) ? low : NaN;
            var dnBreak = (in_showBreaks && this._twbHasPL && this._twbDnos > prevDn) ? high : NaN;
            return [upBreak, dnBreak, NaN];
        };
    }
})
