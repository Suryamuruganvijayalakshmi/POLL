/*
 * ClassPoll Pure-JS Vector PDF Report Generator
 * Zero external dependencies — CSP-safe — downloads a crisp A4 .pdf containing:
 *   - Poll header & KPI summary cards
 *   - Vector Donut Chart (Polled vs Unpolled)
 *   - Vector Horizontal Bar Graph (Votes per option)
 *   - Paginated Polled Students table
 *   - Paginated Unpolled Students table
 */
(function () {
  'use strict';

  const PAGE_W = 595.28;
  const PAGE_H = 841.89;
  const MARGIN = 36;
  const CONTENT_W = PAGE_W - MARGIN * 2;
  const BOTTOM_SAFE = 48;

  function cleanText(str) {
    return String(str == null ? '' : str)
      .replace(/[\u2013\u2014]/g, '-')
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/\u2026/g, '...')
      .replace(/\u00B7/g, '|')
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function pdfEsc(str) {
    return cleanText(str)
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');
  }

  function truncate(str, maxChars) {
    const s = cleanText(str);
    return s.length <= maxChars ? s : s.slice(0, Math.max(1, maxChars - 3)) + '...';
  }

  function fmt(n) {
    return Number(n).toFixed(2);
  }

  function hexRgb(hex) {
    const h = hex.replace('#', '');
    const v = parseInt(h, 16);
    return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
  }

  function fmtDate(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '-';
    return cleanText(d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }));
  }

  function createDoc() {
    const pages = [];
    let cmds = [];
    let y = PAGE_H - MARGIN;

    const ops = {
      newPage() {
        if (cmds.length) pages.push(cmds);
        cmds = [];
        y = PAGE_H - MARGIN;
      },
      getY() {
        return y;
      },
      setY(val) {
        y = val;
      },
      fill(hex) {
        const [r, g, b] = hexRgb(hex);
        cmds.push(`${fmt(r)} ${fmt(g)} ${fmt(b)} rg`);
      },
      stroke(hex, lw = 0.6) {
        const [r, g, b] = hexRgb(hex);
        cmds.push(`${fmt(lw)} w ${fmt(r)} ${fmt(g)} ${fmt(b)} RG`);
      },
      rect(x, yBottom, w, h, fillHex, strokeHex = null, lw = 0.6) {
        if (fillHex) ops.fill(fillHex);
        if (strokeHex) ops.stroke(strokeHex, lw);
        cmds.push(`${fmt(x)} ${fmt(yBottom)} ${fmt(w)} ${fmt(h)} re ${fillHex && strokeHex ? 'B' : fillHex ? 'f' : 'S'}`);
      },
      line(x1, y1, x2, y2, strokeHex, lw = 0.5) {
        ops.stroke(strokeHex, lw);
        cmds.push(`${fmt(x1)} ${fmt(y1)} m ${fmt(x2)} ${fmt(y2)} l S`);
      },
      text(x, yBase, str, size = 10, bold = false, color = '#0F172A', align = 'left') {
        const clean = cleanText(str);
        if (!clean) return;
        const estW = clean.length * size * (bold ? 0.56 : 0.51);
        let tx = x;
        if (align === 'center') tx = x - estW / 2;
        else if (align === 'right') tx = x - estW;
        ops.fill(color);
        cmds.push(`BT /${bold ? 'F2' : 'F1'} ${fmt(size)} Tf 1 0 0 1 ${fmt(tx)} ${fmt(yBase)} Tm (${pdfEsc(clean)}) Tj ET`);
      },
      wedge(cx, cy, radius, startDeg, endDeg, fillHex) {
        const sweep = endDeg - startDeg;
        if (sweep <= 0.05) return;
        const steps = Math.max(8, Math.ceil((sweep / 360) * 72));
        ops.fill(fillHex);
        cmds.push(`${fmt(cx)} ${fmt(cy)} m`);
        for (let i = 0; i <= steps; i++) {
          const rad = ((startDeg + (sweep * i) / steps) * Math.PI) / 180;
          cmds.push(`${fmt(cx + Math.cos(rad) * radius)} ${fmt(cy + Math.sin(rad) * radius)} l`);
        }
        cmds.push('f');
      },
      circle(cx, cy, radius, fillHex) {
        ops.wedge(cx, cy, radius, 0, 360, fillHex);
      },
      finalize() {
        if (cmds.length) pages.push(cmds);
        const total = pages.length;

        // Add subtle footer to every page
        const finalStreams = pages.map((pCmds, idx) => {
          const fCmds = pCmds.slice();
          fCmds.push('0.5 w 0.886 0.910 0.941 RG');
          fCmds.push(`${fmt(MARGIN)} 34 m ${fmt(PAGE_W - MARGIN)} 34 l S`);
          fCmds.push('0.392 0.455 0.545 rg');
          fCmds.push(`BT /F1 8 Tf 1 0 0 1 ${fmt(MARGIN)} 22 Tm (LostPoll by Zenithway Solutions | signbridge.click) Tj ET`);
          const pgLabel = `Page ${idx + 1} of ${total}`;
          const px = PAGE_W - MARGIN - pgLabel.length * 8 * 0.51;
          fCmds.push(`BT /F1 8 Tf 1 0 0 1 ${fmt(px)} 22 Tm (${pdfEsc(pgLabel)}) Tj ET`);
          return fCmds.join('\n');
        });

        // Build raw PDF 1.4 objects
        const objects = [];
        const addObj = (body) => {
          objects.push(body);
          return objects.length;
        };

        const catalogId = addObj('');
        const pagesId = addObj('');
        const fontRegId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
        const fontBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');

        const pageIds = [];
        for (const stream of finalStreams) {
          const contentId = addObj(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
          const pageId = addObj(
            `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${fmt(PAGE_W)} ${fmt(PAGE_H)}] ` +
            `/Resources << /Font << /F1 ${fontRegId} 0 R /F2 ${fontBoldId} 0 R >> >> ` +
            `/Contents ${contentId} 0 R >>`
          );
          pageIds.push(pageId);
        }

        objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
        objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

        let pdf = '%PDF-1.4\n';
        const offsets = [0];
        for (let i = 0; i < objects.length; i++) {
          offsets.push(pdf.length);
          pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
        }
        const xrefPos = pdf.length;
        pdf += `xref\n0 ${objects.length + 1}\n`;
        pdf += '0000000000 65535 f \n';
        for (let i = 1; i <= objects.length; i++) {
          pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
        }
        pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
        return new Blob([pdf], { type: 'application/pdf' });
      }
    };

    return ops;
  }

  function downloadPollPdf(data) {
    const { poll, totals, options = [], polled = [], unpolled = [] } = data;
    const doc = createDoc();
    doc.newPage();

    // Header banner
    const bannerH = 66;
    const bannerBottom = PAGE_H - MARGIN - bannerH;
    doc.rect(MARGIN, bannerBottom, CONTENT_W, bannerH, '#1D4ED8');
    doc.text(MARGIN + 16, bannerBottom + 44, 'LOSTPOLL BY ZENITHWAY SOLUTIONS - POLL REPORT', 9, true, '#BFDBFE');
    doc.text(MARGIN + 16, bannerBottom + 23, truncate(poll.title, 62), 16, true, '#FFFFFF');
    const meta = `Status: ${poll.isClosed ? 'Closed' : 'Open'}   |   Generated: ${fmtDate(new Date().toISOString())}${poll.deadline ? `   |   Deadline: ${fmtDate(poll.deadline)}` : ''}`;
    doc.text(MARGIN + 16, bannerBottom + 9, meta, 8.5, false, '#DBEAFE');

    let y = bannerBottom - 16;

    // Optional description
    if (poll.description) {
      doc.text(MARGIN, y - 4, truncate(poll.description, 105), 9, false, '#475569');
      y -= 20;
    }

    // 3 KPI Cards
    const gap = 10;
    const cardW = (CONTENT_W - gap * 2) / 3;
    const cardH = 54;
    const kpis = [
      { label: 'TOTAL STUDENTS', value: String(totals.totalStudents), color: '#0F172A', bg: '#F8FAFC', border: '#CBD5E1' },
      { label: `POLLED (${totals.responseRate}%)`, value: String(totals.polledCount), color: '#047857', bg: '#ECFDF5', border: '#A7F3D0' },
      { label: 'UNPOLLED', value: String(totals.unpolledCount), color: totals.unpolledCount > 0 ? '#BE123C' : '#047857', bg: totals.unpolledCount > 0 ? '#FFF1F2' : '#ECFDF5', border: totals.unpolledCount > 0 ? '#FECDD3' : '#A7F3D0' }
    ];
    kpis.forEach((k, idx) => {
      const cx = MARGIN + idx * (cardW + gap);
      doc.rect(cx, y - cardH, cardW, cardH, k.bg, k.border, 0.8);
      doc.text(cx + cardW / 2, y - 27, k.value, 22, true, k.color, 'center');
      doc.text(cx + cardW / 2, y - 43, k.label, 8, true, '#475569', 'center');
    });
    y -= cardH + 16;

    // Charts Row (Donut + Horizontal Bar Graph)
    const chartBoxH = 198;
    const leftW = 190;
    const rightW = CONTENT_W - leftW - 12;
    const chartBottom = y - chartBoxH;

    // Left: Completion Donut Chart
    doc.rect(MARGIN, chartBottom, leftW, chartBoxH, '#FFFFFF', '#E2E8F0', 0.8);
    doc.text(MARGIN + 12, y - 18, 'Completion Chart', 10.5, true, '#0F172A');

    const dcx = MARGIN + leftW / 2;
    const dcy = chartBottom + 106;
    const outerR = 54;
    const innerR = 33;

    if (totals.totalStudents === 0) {
      doc.circle(dcx, dcy, outerR, '#E2E8F0');
    } else if (totals.polledCount === 0) {
      doc.circle(dcx, dcy, outerR, '#E11D48');
    } else if (totals.unpolledCount === 0) {
      doc.circle(dcx, dcy, outerR, '#059669');
    } else {
      const polledDeg = (totals.polledCount / totals.totalStudents) * 360;
      doc.wedge(dcx, dcy, outerR, 90 - polledDeg, 90, '#059669');
      doc.wedge(dcx, dcy, outerR, 90, 90 + (360 - polledDeg), '#E11D48');
    }
    doc.circle(dcx, dcy, innerR, '#FFFFFF');
    doc.text(dcx, dcy - 2, `${totals.responseRate}%`, 16, true, '#0F172A', 'center');
    doc.text(dcx, dcy - 14, 'POLLED', 7.5, true, '#64748B', 'center');

    // Donut legend
    doc.rect(MARGIN + 18, chartBottom + 24, 9, 9, '#059669');
    doc.text(MARGIN + 32, chartBottom + 25.5, `Polled: ${totals.polledCount}`, 8.5, true, '#065F46');
    doc.rect(MARGIN + 100, chartBottom + 24, 9, 9, '#E11D48');
    doc.text(MARGIN + 114, chartBottom + 25.5, `Unpolled: ${totals.unpolledCount}`, 8.5, true, '#9F123C');

    // Right: Option Breakdown Bar Graph
    const rx = MARGIN + leftW + 12;
    doc.rect(rx, chartBottom, rightW, chartBoxH, '#FFFFFF', '#E2E8F0', 0.8);
    doc.text(rx + 12, y - 18, 'Option Breakdown Graph', 10.5, true, '#0F172A');

    const maxOpts = options.slice(0, 7);
    const barColors = ['#1D4ED8', '#0284C7', '#4F46E5', '#7C3AED', '#059669', '#D97706', '#E11D48'];
    const maxScale = Math.max(
      1,
      ...maxOpts.map((o) => (o.limit ? Math.max(o.limit, o.count) : o.count))
    );

    if (maxOpts.length === 0) {
      doc.text(rx + rightW / 2, chartBottom + chartBoxH / 2, 'No options found', 9, false, '#64748B', 'center');
    } else {
      const availH = chartBoxH - 42;
      const rowH = Math.min(26, availH / maxOpts.length);
      const barAreaW = rightW - 24;
      let by = y - 38;

      maxOpts.forEach((opt, i) => {
        const label = truncate(opt.label, 34);
        const countTxt = `${opt.count}${opt.limit ? `/${opt.limit}` : ''} (${opt.percentOfPolled}%)${opt.isFull ? ' FULL' : ''}`;
        doc.text(rx + 12, by, label, 8.2, true, '#1E293B');
        doc.text(rx + rightW - 12, by, countTxt, 8, false, '#475569', 'right');
        const trackY = by - 9;
        doc.rect(rx + 12, trackY, barAreaW, 6.5, '#E2E8F0');
        const ratio = Math.min(1, opt.count / maxScale);
        if (ratio > 0) {
          doc.rect(rx + 12, trackY, Math.max(3, barAreaW * ratio), 6.5, opt.isFull ? '#D97706' : barColors[i % barColors.length]);
        }
        by -= rowH;
      });

      if (options.length > 7) {
        doc.text(rx + 12, chartBottom + 8, `+ ${options.length - 7} more option(s) in CSV export`, 7.5, false, '#64748B');
      }
    }

    y = chartBottom - 20;

    // Helper for paginated tables
    function drawTable(title, badgeText, headerBg, headerColor, columns, rows) {
      const drawSectionHeader = (continued) => {
        doc.rect(MARGIN, y - 22, CONTENT_W, 22, headerBg, null);
        doc.text(MARGIN + 10, y - 14.5, `${title}${continued ? ' (cont.)' : ''}`, 10, true, headerColor);
        doc.text(MARGIN + CONTENT_W - 10, y - 14.5, badgeText, 8.5, true, headerColor, 'right');
        y -= 22;

        // Column header row
        doc.rect(MARGIN, y - 18, CONTENT_W, 18, '#F1F5F9', '#CBD5E1', 0.5);
        columns.forEach((col) => {
          doc.text(col.x + 4, y - 12, col.label, 7.8, true, '#334155');
        });
        y -= 18;
      };

      if (y - 68 < BOTTOM_SAFE) {
        doc.newPage();
        y = PAGE_H - MARGIN;
      }

      drawSectionHeader(false);

      if (rows.length === 0) {
        doc.rect(MARGIN, y - 24, CONTENT_W, 24, '#FFFFFF', '#E2E8F0', 0.5);
        doc.text(MARGIN + 10, y - 15, 'None.', 8.5, false, '#64748B');
        y -= 32;
        return;
      }

      const rowH = 17;
      rows.forEach((rowVals, idx) => {
        if (y - rowH < BOTTOM_SAFE) {
          doc.newPage();
          y = PAGE_H - MARGIN;
          drawSectionHeader(true);
        }
        doc.rect(MARGIN, y - rowH, CONTENT_W, rowH, idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF', '#E2E8F0', 0.35);
        columns.forEach((col, cIdx) => {
          doc.text(col.x + 4, y - 11.5, truncate(rowVals[cIdx], col.maxChars), 7.8, col.bold || false, '#0F172A');
        });
        y -= rowH;
      });
      y -= 16;
    }

    // Table 1: Polled Students
    drawTable(
      'POLLED STUDENTS',
      `${polled.length} student(s)`,
      '#047857',
      '#FFFFFF',
      [
        { label: '#', x: MARGIN, maxChars: 4 },
        { label: 'REGISTER NO', x: MARGIN + 26, maxChars: 16, bold: true },
        { label: 'NAME', x: MARGIN + 114, maxChars: 30 },
        { label: 'SELECTED OPTION', x: MARGIN + 286, maxChars: 28 },
        { label: 'TIME', x: MARGIN + 440, maxChars: 16 }
      ],
      polled.map((r, i) => [
        String(i + 1),
        r.regNo,
        r.name,
        (r.optionLabels || []).join(', ') || '-',
        fmtDate(r.updatedAt)
      ])
    );

    // Table 2: Unpolled Students
    drawTable(
      'UNPOLLED STUDENTS',
      `${unpolled.length} student(s)`,
      '#BE123C',
      '#FFFFFF',
      [
        { label: '#', x: MARGIN, maxChars: 4 },
        { label: 'REGISTER NO', x: MARGIN + 26, maxChars: 18, bold: true },
        { label: 'STUDENT NAME', x: MARGIN + 135, maxChars: 55 }
      ],
      unpolled.map((m, i) => [
        String(i + 1),
        m.regNo,
        m.name
      ])
    );

    const blob = doc.finalize();
    const safeName = cleanText(poll.title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'poll-report';
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}-report.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  window.ClassPollPDF = { downloadPollPdf };
})();
