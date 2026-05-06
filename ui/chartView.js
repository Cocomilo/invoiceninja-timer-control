import St from 'gi://St';

/**
 * Tiny daily-hours bar chart, drawn with Cairo on an St.DrawingArea.
 *
 * data: [{ date: Date, hours: number }, ...]   (oldest → newest)
 *
 * Exposed:
 *   .actor   — the St.DrawingArea (add into a PopupBaseMenuItem)
 *   .setData(data)  — re-render with new data
 */
export class ChartView {
    constructor({ data = [], height = 80 } = {}) {
        this._data = data;
        this._area = new St.DrawingArea({
            height,
            x_expand: true,
            style_class: 'inj-chart',
        });
        this._area.connect('repaint', (a) => this._draw(a));
    }

    get actor() { return this._area; }

    setData(data) {
        this._data = data ?? [];
        this._area.queue_repaint();
    }

    _draw(area) {
        const cr = area.get_context();
        const [w, h] = area.get_surface_size();

        const padTop = 6, padBottom = 16, padLeft = 6, padRight = 6;
        const chartW = Math.max(0, w - padLeft - padRight);
        const chartH = Math.max(0, h - padTop - padBottom);
        const days = this._data;

        if (!days.length || chartW <= 0 || chartH <= 0) {
            cr.$dispose();
            return;
        }

        // Subtle baseline
        cr.setSourceRGBA(1, 1, 1, 0.10);
        cr.setLineWidth(1);
        cr.moveTo(padLeft, padTop + chartH + 0.5);
        cr.lineTo(padLeft + chartW, padTop + chartH + 0.5);
        cr.stroke();

        const maxHours = Math.max(...days.map(d => d.hours), 0.5);
        const barCount = days.length;
        const gap = 4;
        const barW = Math.max(2,
            (chartW - gap * (barCount - 1)) / barCount);

        const todayMidnight = new Date();
        todayMidnight.setHours(0, 0, 0, 0);

        for (let i = 0; i < barCount; i++) {
            const day = days[i];
            const ratio = day.hours / maxHours;
            const bh = ratio > 0
                ? Math.max(2, ratio * chartH)
                : 1; // 1px stub for empty days
            const x = padLeft + i * (barW + gap);
            const y = padTop + chartH - bh;

            const isToday = day.date.getTime() === todayMidnight.getTime();
            if (isToday) {
                cr.setSourceRGBA(0.18, 0.76, 0.49, 0.95); // green
            } else if (day.hours > 0) {
                cr.setSourceRGBA(0.21, 0.52, 0.89, 0.75); // blue
            } else {
                cr.setSourceRGBA(1, 1, 1, 0.10); // empty stub
            }
            roundedRect(cr, x, y, barW, bh, 2);
            cr.fill();
        }

        // Day initials
        cr.setSourceRGBA(1, 1, 1, 0.55);
        cr.selectFontFace('Sans', 0, 0);
        cr.setFontSize(10);
        const initials = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
        for (let i = 0; i < barCount; i++) {
            const initial = initials[days[i].date.getDay()];
            const ext = cr.textExtents(initial);
            const cx = padLeft + i * (barW + gap) + barW / 2;
            const ty = padTop + chartH + padBottom - 4;
            cr.moveTo(cx - ext.width / 2, ty);
            cr.showText(initial);
        }

        cr.$dispose();
    }
}

function roundedRect(cr, x, y, w, h, r) {
    if (h < 2 * r) r = h / 2;
    if (w < 2 * r) r = w / 2;
    cr.newSubPath();
    cr.arc(x + w - r, y + r, r, -Math.PI / 2, 0);
    cr.arc(x + w - r, y + h - r, r, 0, Math.PI / 2);
    cr.arc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
    cr.arc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
    cr.closePath();
}
