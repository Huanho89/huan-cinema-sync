/**
 * Huan Cinema Sync - Dynamic Randomized Excel Disguise Generator (v2.6)
 * Generates 4 authentic, privacy-safe Excel/Sheets visual templates with freshly randomized
 * rows, dates, cumulative totals, and highlight colors on every Boss Key press (never repeating twice in a row).
 */
window.BossDisguise = (function () {
  let lastTemplateIdx = -1;

  function randInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  function pick(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function randHex(len) {
    const chars = '0123456789ABCDEF';
    let out = '';
    for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  }

  function formatDateOffset(daysAgo) {
    const d = new Date(Date.now() - daysAgo * 86400000);
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  }

  // Shared inline stylesheet so it renders identically inside Main Tab, Document PiP, and pip.html
  const STYLE_CSS = `
    .bd-root {
      width: 100%; height: 100%; background: #ffffff; color: #111827;
      font-family: Calibri, Arial, 'Segoe UI', sans-serif;
      display: flex; flex-direction: column; overflow: hidden;
    }
    .bd-excel-top {
      background: #107c41; color: #ffffff; padding: 3px 8px;
      display: flex; align-items: center; justify-content: space-between;
      font-size: 11px; flex-shrink: 0;
    }
    .bd-excel-top-left { display: flex; align-items: center; gap: 8px; font-weight: 600; }
    .bd-excel-icon {
      display: inline-grid; place-items: center; width: 15px; height: 15px;
      background: #fff; color: #107c41; border-radius: 2px; font-weight: 800; font-size: 10px;
    }
    .bd-excel-tabs { font-size: 10px; opacity: 0.9; display: flex; gap: 10px; }
    .bd-formula-bar {
      display: flex; align-items: center; background: #f3f4f6;
      border-bottom: 1px solid #cbd5e1; font-size: 10.5px; color: #374151;
      height: 22px; flex-shrink: 0;
    }
    .bd-namebox {
      width: 44px; text-align: center; border-right: 1px solid #cbd5e1;
      background: #fff; height: 100%; line-height: 21px; font-weight: 600;
    }
    .bd-fx {
      width: 24px; text-align: center; font-style: italic; font-weight: 700;
      color: #6b7280; border-right: 1px solid #cbd5e1; height: 100%; line-height: 21px;
    }
    .bd-formula-val {
      flex: 1; padding: 0 8px; background: #fff; height: 100%; line-height: 21px;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-family: Consolas, monospace; font-size: 10px;
    }
    .bd-scroll { flex: 1; overflow: auto; background: #fff; }
    .bd-tbl {
      width: 100%; border-collapse: collapse; font-size: 11px; line-height: 1.3;
    }
    .bd-tbl.compact { font-size: 10px; }
    .bd-tbl th, .bd-tbl td {
      border: 1px solid #d1d5db; padding: 3px 6px; vertical-align: middle; height: 21px;
    }
    .bd-empty-row td { background: #fff !important; color: transparent !important; border-color: #e5e7eb !important; }
    /* Template 1: Event Tracking Sheet */
    .bd-t1 th { background: #f3f4f6; color: #111827; font-weight: 700; text-align: left; }
    .bd-t1 td { text-align: center; }
    .bd-t1 .bd-link { color: #1d4ed8; text-decoration: underline; word-break: break-all; font-size: 10px; }
    /* Template 2: Unit Filter Sheet */
    .bd-t2 th, .bd-t2 td { border: 1px solid #1f2937; }
    .bd-t2 th { background: #e5e7eb; color: #000; font-weight: 700; text-align: center; }
    .bd-t2 td { text-align: center; }
    .bd-t2 tr.row-warn td { color: #dc2626; font-weight: 500; }
    .bd-t2 tr.row-hl td { background: #ffff00; color: #000; font-weight: 600; }
    .bd-filter-arrow { float: right; font-size: 8px; color: #4b5563; background: #f9fafb; border: 1px solid #9ca3af; padding: 0 2px; }
    /* Template 3: Daily KPI Summary Sheet */
    .bd-t3 th, .bd-t3 td { border: 1px solid #374151; text-align: center; }
    .bd-t3 .h-peach { background: #fff2cc; color: #b45309; font-weight: 700; }
    .bd-t3 .h-sub { background: #fff8e6; color: #111827; font-weight: 700; }
    .bd-t3 .c-cum { background: #e2efda; color: #1e3a8a; font-weight: 700; }
    .bd-t3 .c-red { color: #dc2626; font-weight: 600; }
    .bd-t3 tr.row-hl td { background: #ffff00 !important; color: #000 !important; font-weight: 700; }
    /* Template 4: Product Benchmark Matrix */
    .bd-t4 th { background: #b91c1c; color: #ffffff; font-weight: 700; text-align: center; border: 1px solid #7f1d1d; }
    .bd-t4 td { border: 1px solid #cbd5e1; text-align: left; vertical-align: top; }
    .bd-t4 .c-bank { color: #166534; font-weight: 700; }
    .bd-t4 .c-center { text-align: center; }
    /* Template 5: Microsoft Word Document */
    .bd-word-top {
      background: #2b579a; color: #ffffff; padding: 3px 8px;
      display: flex; align-items: center; justify-content: space-between;
      font-size: 11px; flex-shrink: 0;
    }
    .bd-word-icon {
      display: inline-grid; place-items: center; width: 15px; height: 15px;
      background: #fff; color: #2b579a; border-radius: 2px; font-weight: 800; font-size: 10px;
    }
    .bd-word-ribbon {
      background: #f3f4f6; border-bottom: 1px solid #d1d5db; padding: 3px 10px;
      font-size: 10px; color: #4b5563; display: flex; gap: 12px; flex-shrink: 0;
    }
    .bd-word-canvas {
      flex: 1; overflow: auto; background: #e5e7eb; padding: 10px;
    }
    .bd-word-page {
      background: #ffffff; max-width: 720px; margin: 0 auto; padding: 14px 18px;
      border: 1px solid #cbd5e1; box-shadow: 0 1px 4px rgba(0,0,0,0.08);
      font-family: 'Times New Roman', Georgia, serif; color: #111827; font-size: 11.5px; line-height: 1.5;
    }
    .bd-word-page.compact { padding: 10px 12px; font-size: 10.5px; line-height: 1.4; }
    .bd-word-hdr { display: flex; justify-content: space-between; font-size: 10px; color: #374151; margin-bottom: 8px; }
    .bd-word-title { text-align: center; font-weight: 700; font-size: 12.5px; margin: 6px 0 8px; color: #111827; }
    .bd-word-sec { font-weight: 700; margin: 8px 0 4px; color: #1e3a8a; }
    .bd-word-list { margin: 4px 0 8px 18px; padding: 0; }
    .bd-word-list li { margin-bottom: 3px; }
    /* Template 6: Microsoft Outlook Mail */
    .bd-mail-top {
      background: #0078d4; color: #ffffff; padding: 4px 8px;
      display: flex; align-items: center; justify-content: space-between;
      font-size: 11px; flex-shrink: 0;
    }
    .bd-mail-icon {
      display: inline-grid; place-items: center; width: 15px; height: 15px;
      background: #fff; color: #0078d4; border-radius: 2px; font-weight: 800; font-size: 10px;
    }
    .bd-mail-toolbar {
      background: #f8fafc; border-bottom: 1px solid #cbd5e1; padding: 3px 10px;
      font-size: 10px; color: #334155; display: flex; gap: 12px; flex-shrink: 0;
    }
    .bd-mail-body {
      flex: 1; overflow: auto; background: #ffffff; padding: 10px 14px;
      font-family: 'Segoe UI', Calibri, sans-serif; font-size: 11px; color: #1f2937; line-height: 1.45;
    }
    .bd-mail-body.compact { padding: 8px 10px; font-size: 10px; }
    .bd-mail-subj { font-size: 12.5px; font-weight: 700; color: #0f172a; margin-bottom: 6px; }
    .bd-mail-meta {
      background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 4px;
      padding: 6px 8px; margin-bottom: 8px; font-size: 10px; color: #475569;
    }
    .bd-mail-meta b { color: #0f172a; }
    /* Template 7: Meeting Notes & Task Checklist */
    .bd-note-top {
      background: #334155; color: #ffffff; padding: 4px 8px;
      display: flex; align-items: center; justify-content: space-between;
      font-size: 11px; flex-shrink: 0;
    }
    .bd-note-icon {
      display: inline-grid; place-items: center; width: 15px; height: 15px;
      background: #fff; color: #334155; border-radius: 2px; font-weight: 800; font-size: 10px;
    }
    .bd-note-body {
      flex: 1; overflow: auto; background: #ffffff; padding: 10px 14px;
      font-family: Consolas, 'Segoe UI', monospace; font-size: 11px; color: #1f2937; line-height: 1.5;
    }
    .bd-note-body.compact { padding: 8px 10px; font-size: 10px; }
    .bd-note-h { font-weight: 700; color: #0f172a; border-bottom: 1px dashed #cbd5e1; padding-bottom: 4px; margin-bottom: 6px; }
    .bd-note-item { display: flex; gap: 6px; margin-bottom: 4px; }
    .bd-note-done { color: #15803d; font-weight: 700; }
    .bd-note-todo { color: #b45309; font-weight: 700; }
  `;

  function makeAppFavicon(bgHex, letter) {
    return (
      'data:image/svg+xml,' +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="5" fill="${bgHex}"/><text x="16" y="23" text-anchor="middle" fill="#fff" font-family="Arial,sans-serif" font-size="20" font-weight="bold">${letter}</text></svg>`
      )
    );
  }

  const FAVICONS = {
    excel: makeAppFavicon('#107c41', 'X'),
    word: makeAppFavicon('#2b579a', 'W'),
    outlook: makeAppFavicon('#0078d4', 'O'),
    notes: makeAppFavicon('#334155', 'N')
  };

  function wrapExcelShell(fileName, cellRef, formulaText, tableHtml) {
    return `
      <div class="bd-root">
        <div class="bd-excel-top">
          <div class="bd-excel-top-left">
            <span class="bd-excel-icon">X</span>
            <span>${fileName} - Excel</span>
          </div>
          <div class="bd-excel-tabs"><span>File</span><span>Home</span><span>Insert</span><span>Data</span><span>View</span></div>
        </div>
        <div class="bd-formula-bar">
          <div class="bd-namebox">${cellRef}</div>
          <div class="bd-fx">fx</div>
          <div class="bd-formula-val">${formulaText}</div>
        </div>
        <div class="bd-scroll">${tableHtml}</div>
      </div>
    `;
  }

  function makeFillerRows(colCount, count) {
    let out = '';
    const cells = '<td>&nbsp;</td>'.repeat(colCount);
    for (let i = 0; i < count; i++) out += `<tr class="bd-empty-row">${cells}</tr>`;
    return out;
  }

  // Template 1: Event & Schedule Tracking Table (synthetic privacy-safe data)
  function buildTemplate1(compact) {
    const units = shuffle([
      'PGD THÀNH PHỐ', 'CHI NHÁNH VŨNG TÀU', 'PGD THANH ĐA', 'PGD HOA LƯ',
      'CN THỦ ĐỨC', 'PGD MINH PHỤNG', 'CN VĨNH LONG', 'PGD PHƯƠNG LÂM',
      'CN ĐỒNG THÁP', 'PGD LÊ THANH NGHỊ', 'CN SÀI GÒN', 'PGD LONG BIÊN',
      'CN NHA TRANG', 'CN QUẢNG NGÃI'
    ]);
    const titles = [
      'Chạm nhịp số - Chốt quà đỉnh Mùa 2',
      'Tiết kiệm Tỷ phú - Ưu đãi cuối năm',
      'Lãi vàng trao tay, gửi ngay thêm lời',
      'Phiên tư vấn giải pháp số Q4',
      'Chương trình ưu đãi khách hàng mới',
      'Gói tài khoản số đẹp & hoàn tiền'
    ];
    const codes = ['CVR, HD2', 'SNL, CN4', 'ITP + WZM', 'XQL, LYA', 'WLG + WJL', 'OVJ, SIZ', 'DVD, GCQ', 'TJB, JFG'];
    const statuses = ['Đã kết thúc', 'Đã kết thúc', 'Đã duyệt', 'Đã duyệt', 'Đang Live'];
    const todayStr = formatDateOffset(0);
    const rowCount = compact ? 7 : 13;

    const rows = [];
    for (let i = 0; i < rowCount; i++) {
      const unit = units[i % units.length];
      const staffCode = `user${randInt(10, 99)}@corp.internal`;
      const startH = pick(['09:00', '10:00', '11:00', '14:00', '15:00']);
      const endH = startH === '11:00' ? '13:00' : startH === '14:00' ? '16:00' : '12:00';
      const status = pick(statuses);
      const id = `EVT-${randHex(8)}`;
      const linkCode = randHex(7).toLowerCase();

      if (compact) {
        rows.push(`
          <tr>
            <td>${id}</td>
            <td>${unit}</td>
            <td>${pick(titles)}</td>
            <td>${todayStr} ${startH}</td>
            <td>${status}</td>
          </tr>
        `);
      } else {
        rows.push(`
          <tr>
            <td>${id}</td>
            <td>${staffCode}</td>
            <td>${unit}</td>
            <td>${pick(titles)}</td>
            <td>${pick(codes)}</td>
            <td>${todayStr} ${startH}</td>
            <td>${todayStr} ${endH}</td>
            <td class="bd-link">https://portal.internal/live/${linkCode}</td>
            <td>${status}</td>
          </tr>
        `);
      }
    }

    const head = compact
      ? '<tr><th>EventID</th><th>Unit</th><th>Title</th><th>StartTime</th><th>Status</th></tr>'
      : '<tr><th>EventID</th><th>CreatedByEmail</th><th>Unit</th><th>Title</th><th>Description</th><th>StartTime</th><th>EndTime</th><th>LiveLink</th><th>Status</th></tr>';

    const fileName = `Event_Schedule_${todayStr.replace(/\//g, '')}.xlsx`;
    return {
      title: fileName,
      html: wrapExcelShell(
        fileName,
        `D${randInt(3, 12)}`,
        `=COUNTA(D2:D${rowCount + 1})`,
        `<table class="bd-tbl bd-t1 ${compact ? 'compact' : ''}">
          <thead>${head}</thead>
          <tbody>${rows.join('')}${makeFillerRows(compact ? 5 : 9, 8)}</tbody>
        </table>`
      )
    };
  }

  // Template 2: Unit Checklist with Excel Filter Arrows + Random Red & Yellow Rows
  function buildTemplate2(compact) {
    const branches = shuffle([
      ['CN NHA TRANG', 'Khu vực 3 (KV Miền Trung)'],
      ['CN NINH BÌNH', 'Khu vực 2 (KV Miền Bắc)'],
      ['PGD LÊ THANH NGHỊ', 'Khu vực 1 (KV Hà Nội)'],
      ['CN NINH THUẬN', 'Khu vực 3 (KV Miền Trung)'],
      ['CN PHÚ MỸ', 'Khu vực 5 (KV Đồng Nai)'],
      ['CN PHÚ NHUẬN', 'Khu vực 4 (KV TPHCM)'],
      ['CN PHÚ QUỐC', 'Khu vực 6 (KV Tây Nam Bộ)'],
      ['CN PHÚ THỌ', 'Khu vực 1 (KV Hà Nội)'],
      ['PGD LONG BIÊN', 'Khu vực 1 (KV Hà Nội)'],
      ['PGD MỸ ĐÌNH', 'Khu vực 1 (KV Hà Nội)'],
      ['CN QUẢNG NGÃI', 'Khu vực 3 (KV Miền Trung)'],
      ['CN QUẢNG NINH', 'Khu vực 2 (KV Miền Bắc)'],
      ['CN SÀI GÒN', 'Khu vực 4 (KV TPHCM)'],
      ['PGD NGUYỄN KHANG', 'Khu vực 1 (KV Hà Nội)'],
      ['CN SÓC TRĂNG', 'Khu vực 6 (KV Tây Nam Bộ)'],
      ['CN THÁI NGUYÊN', 'Khu vực 1 (KV Hà Nội)'],
      ['CN THỦ ĐỨC', 'Khu vực 4 (KV TPHCM)'],
      ['CN VĨNH LONG', 'Khu vực 6 (KV Tây Nam Bộ)'],
      ['CN VŨNG TÀU', 'Khu vực 5 (KV Đồng Nai)']
    ]);
    const rowCount = compact ? 9 : 18;
    const startStt = randInt(41, 75);
    const warnIdx = randInt(1, Math.min(5, rowCount - 2));
    let hlIdx = randInt(2, rowCount - 1);
    if (hlIdx === warnIdx) hlIdx = (hlIdx + 1) % rowCount;

    const rows = [];
    for (let i = 0; i < rowCount; i++) {
      const [unit, region] = branches[i % branches.length];
      const cls = i === warnIdx ? 'row-warn' : i === hlIdx ? 'row-hl' : '';
      const note = i === warnIdx ? 'Phiên trước chưa đủ điều kiện' : '';
      const report = i === hlIdx ? `${randInt(2, 3)} phiên` : '';
      rows.push(`
        <tr class="${cls}">
          <td>${startStt + i}</td>
          <td>${unit}</td>
          <td>${note}</td>
          <td>${region}</td>
          <td>R</td>
          <td>${report}</td>
        </tr>
      `);
    }

    const fileName = 'TheoDoi_DVKD_Q4.xlsx';
    return {
      title: fileName,
      html: wrapExcelShell(
        fileName,
        `C${startStt + hlIdx}`,
        `=COUNTIF(F2:F95,"R")`,
        `<table class="bd-tbl bd-t2 ${compact ? 'compact' : ''}">
          <thead>
            <tr>
              <th>STT <span class="bd-filter-arrow">▼</span></th>
              <th>ĐVKD <span class="bd-filter-arrow">▼</span></th>
              <th>Note <span class="bd-filter-arrow">▼</span></th>
              <th>KV <span class="bd-filter-arrow">▼</span></th>
              <th>ĐẶT LỊCH <span class="bd-filter-arrow">▼</span></th>
              <th>BÁO CÁO <span class="bd-filter-arrow">▼</span></th>
            </tr>
          </thead>
          <tbody>${rows.join('')}${makeFillerRows(6, 6)}</tbody>
        </table>`
      )
    };
  }

  // Template 3: Daily KPI & Cumulative Tracking Table (Peach Header + Green Cum Column + Yellow Row)
  function buildTemplate3(compact) {
    const rowCount = compact ? 9 : 17;
    let cum = randInt(4100, 5200);
    let totalKhaiThac = 0;
    let totalChuaLk = 0;
    let totalDaLk = 0;
    let totalNoContact = 0;
    let totalNoNeed = 0;
    const hlIdx = randInt(2, rowCount - 3);

    const dataRows = [];
    for (let i = rowCount - 1; i >= 0; i--) {
      const isFuture = i < 2;
      const khaiThac = isFuture ? 0 : randInt(14, 155);
      const chuaLk = isFuture ? 0 : randInt(1, Math.max(2, Math.floor(khaiThac * 0.22)));
      const daLk = Math.max(0, khaiThac - chuaLk);
      const noContact = isFuture ? 0 : randInt(0, 18);
      const noNeed = isFuture ? 0 : randInt(0, 9);
      if (!isFuture) cum += khaiThac;

      totalKhaiThac += khaiThac;
      totalChuaLk += chuaLk;
      totalDaLk += daLk;
      totalNoContact += noContact;
      totalNoNeed += noNeed;

      dataRows.push({
        date: formatDateOffset(i),
        cum: isFuture ? 0 : cum,
        khaiThac,
        chuaLk,
        daLk,
        noContact,
        noNeed
      });
    }

    const bodyHtml = dataRows
      .map((r, idx) => `
        <tr class="${idx === hlIdx ? 'row-hl' : ''}">
          <td>${r.date}</td>
          <td class="c-cum">${r.cum}</td>
          <td>${r.khaiThac}</td>
          ${compact ? '' : '<td>0</td>'}
          <td class="c-red">${r.chuaLk}</td>
          <td>${r.daLk}</td>
          ${compact ? '' : `<td>${r.noContact}</td><td>${r.noNeed}</td>`}
        </tr>
      `)
      .join('');

    const fileName = 'BaoCao_LuyKe_HangNgay.xlsx';
    return {
      title: fileName,
      html: wrapExcelShell(
        fileName,
        `B${hlIdx + 4}`,
        `=SUM(C4:C${rowCount + 3})`,
        `<table class="bd-tbl bd-t3 ${compact ? 'compact' : ''}">
          <thead>
            <tr>
              <th rowspan="3" class="h-sub">Ngày</th>
              <th colspan="${compact ? 2 : 3}" class="h-peach">SỐ LƯỢNG</th>
              <th colspan="2" class="h-peach">LIÊN KẾT BANK</th>
              ${compact ? '' : '<th colspan="2" class="h-peach">CHĂM SÓC</th>'}
            </tr>
            <tr>
              <th rowspan="2" class="h-sub">Lũy Kế</th>
              <th class="h-peach">${totalKhaiThac}</th>
              ${compact ? '' : `<th class="h-peach">${randInt(30, 85)}</th>`}
              <th class="h-peach">${totalChuaLk}</th>
              <th class="h-peach">${totalDaLk}</th>
              ${compact ? '' : `<th class="h-peach">${totalNoContact}</th><th class="h-peach">${totalNoNeed}</th>`}
            </tr>
            <tr>
              <th class="h-sub">Tổng Khai Thác</th>
              ${compact ? '' : '<th class="h-sub">Loa</th>'}
              <th class="h-sub">Chưa LK Bank</th>
              <th class="h-sub">Đã LK Bank</th>
              ${compact ? '' : '<th class="h-sub">Không liên hệ được</th><th class="h-sub">Không có nhu cầu</th>'}
            </tr>
          </thead>
          <tbody>${bodyHtml}${makeFillerRows(compact ? 5 : 8, 6)}</tbody>
        </table>`
      )
    };
  }

  // Template 4: Banking Product Benchmark Matrix (Crimson Header + Big4/TMCP Comparison)
  function buildTemplate4(compact) {
    const items = shuffle([
      {
        bank: 'Vietcombank (VCB)',
        group: 'Big4',
        period: 'Áp dụng Q4/2026',
        c1: 'Thưởng mở mới 500.000đ – 2.100.000đ; miễn phí TK số đẹp; hoàn tới 0,4% giao dịch QR.',
        c2: 'Bộ giải pháp Digishop + OneQR tích hợp thông báo giọng nói & SoftPOS trên điện thoại.',
        c3: 'Tặng gói HĐĐT, miễn phí Chữ ký số & kết nối phần mềm bán hàng theo NĐ 70.',
        c4: 'Ưu đãi giảm tới 0,5%/năm lãi suất vay cho HKD duy trì số dư CASA.'
      },
      {
        bank: 'VietinBank',
        group: 'Big4',
        period: 'Đến 31/12/2026',
        c1: 'Tặng tiền mặt tới 2.100.000đ/HKD khi duy trì số dư & liên kết thanh toán QR.',
        c2: 'Tặng loa thông báo nhận tiền 0đ, gói Shop365 tài trợ tới 100% chi phí phần mềm.',
        c3: 'Tích hợp xuất HĐĐT, chữ ký số & kê khai thuế đồng bộ phần mềm kế toán.',
        c4: 'Gói vay FastFlow lãi suất từ 5,1%/năm, thấu chi tín chấp tới 1 tỷ đồng.'
      },
      {
        bank: 'BIDV',
        group: 'Big4',
        period: 'Đến 31/12/2026',
        c1: 'Miễn phí 1.000 giao dịch thanh toán tự động/năm; miễn phí mở TK số đẹp.',
        c2: 'Ứng dụng MyShop Pro quản lý bán hàng & doanh thu, hỗ trợ cấp Loa thông báo.',
        c3: 'Chuẩn hóa tài khoản kinh doanh tách bạch dòng tiền, kết nối đối tác HĐĐT.',
        c4: 'Thấu chi hạn mức tới 3 tỷ đồng; gói tín dụng ưu đãi dành cho tiểu thương.'
      },
      {
        bank: 'Agribank',
        group: 'Big4',
        period: 'Xuyên suốt 2026',
        c1: 'Gói đồng hành cùng HKD: miễn phí mở & quản lý tài khoản, tặng bảo hiểm giao dịch.',
        c2: 'Trang bị Loa thông báo Soundbox + VoiceOTT tích hợp trên ngân hàng số.',
        c3: 'Miễn phí 3 năm không giới hạn hóa đơn điện tử và chữ ký số HSM.',
        c4: 'Hạn mức thấu chi không tài sản bảo đảm, giảm 0,6%–1,2%/năm lãi suất.'
      },
      {
        bank: 'VPBank',
        group: 'TMCP',
        period: 'Q4/2026 – Q1/2027',
        c1: 'Thưởng giới thiệu 300.000đ/HKD; hoàn 10% tiền nộp thuế định kỳ hàng tháng.',
        c2: 'Chiến dịch tặng Loa thông báo miễn phí + App quản lý doanh thu đa chi nhánh.',
        c3: 'Nộp thuế điện tử 1 chạm trên App, chuyển đổi gói hóa đơn điện tử nhanh.',
        c4: 'Vay tín chấp hạn mức tới 500 triệu đ, phê duyệt tự động trong ngày.'
      }
    ]);

    const rows = items.slice(0, compact ? 4 : 5).map((it, idx) => `
      <tr>
        <td class="c-center">${idx + 1}</td>
        <td class="c-bank">${it.bank}</td>
        <td class="c-center">${it.group}</td>
        <td>${it.period}</td>
        <td>${it.c1}</td>
        ${compact ? '' : `<td>${it.c2}</td><td>${it.c3}</td><td>${it.c4}</td>`}
      </tr>
    `).join('');

    const fileName = 'SoSanh_ChinhSach_ThiTruong_2026.xlsx';
    return {
      title: fileName,
      html: wrapExcelShell(
        fileName,
        'B2',
        'Benchmark Chính sách HKD - Big4 & TMCP (Cập nhật Q4/2026)',
        `<table class="bd-tbl bd-t4 ${compact ? 'compact' : ''}">
          <thead>
            <tr>
              <th>STT</th>
              <th>Ngân hàng</th>
              <th>Nhóm</th>
              <th>Hiệu lực</th>
              <th>C1. Tiền mặt / Hoàn tiền &amp; Phí</th>
              ${compact ? '' : '<th>C2. Loa Soundbox / POS</th><th>C3. Chuyển đổi số Thuế &amp; HĐĐT</th><th>C4. Vốn lưu động &amp; CASA</th>'}
            </tr>
          </thead>
          <tbody>${rows}${makeFillerRows(compact ? 5 : 8, 5)}</tbody>
        </table>`
      )
    };
  }

  // Template 5: Microsoft Word Corporate Proposal / Summary Memo
  function buildTemplate5(compact) {
    const docNum = randInt(120, 489);
    const today = formatDateOffset(0);
    const topics = [
      {
        file: 'ToTrinh_KeHoach_Q1_2027.docx',
        heading: 'TỜ TRÌNH ĐỀ XUẤT KẾ HOẠCH TRIỂN KHAI KINH DOANH QUÝ I/2027',
        intro: 'Căn cứ định hướng mở rộng mạng lưới khách hàng doanh nghiệp và hộ kinh doanh trọng điểm năm 2027, Phòng Kế hoạch Tổng hợp kính trình Ban Lãnh đạo phương án phân bổ chỉ tiêu giai đoạn đầu năm.'
      },
      {
        file: 'BaoCao_DanhGia_HieuQua_Q4.docx',
        heading: 'BÁO CÁO TỔNG KẾT HIỆU QUẢ CHIẾN DỊCH CHUYỂN ĐỔI SỐ QUÝ IV',
        intro: 'Tổng hợp kết quả rà soát dữ liệu vận hành trên toàn hệ thống đến ngày ' + today + ', tỷ lệ kích hoạt dịch vụ thanh toán không tiền mặt tăng ' + randInt(14, 28) + '% so với cùng kỳ quý trước.'
      },
      {
        file: 'DeXuat_ToiUu_QuyTrinh_VanHanh.docx',
        heading: 'ĐỀ XUẤT CHUẨN HÓA QUY TRÌNH ĐỐI SOÁT & PHÊ DUYỆT ĐỊNH KỲ',
        intro: 'Nhằm rút ngắn thời gian xử lý hồ sơ và nâng cao độ chính xác báo cáo cuối tuần giữa các đơn vị khu vực, tổ công tác đề xuất áp dụng bộ biểu mẫu kiểm soát tự động từ tháng tới.'
      }
    ];
    const picked = pick(topics);
    const bullets = shuffle([
      `Hoàn thiện rà soát ${randInt(35, 88)} đơn vị trọng điểm thuộc Khu vực 1 và Khu vực 4 trước ngày ${formatDateOffset(-3)}.`,
      `Tỷ lệ hoàn thành chỉ tiêu lũy kế đạt ${randInt(92, 114)},${randInt(1, 9)}% kế hoạch phân bổ theo tuần.`,
      `Phối hợp bộ phận Vận hành cập nhật biểu mẫu báo cáo tổng hợp định kỳ vào 16:00 thứ Sáu hàng tuần.`,
      `Đề xuất bổ sung gói hỗ trợ truyền thông và tài liệu hướng dẫn chuẩn cho nhóm đơn vị mới triển khai.`,
      `Theo dõi sát tiến độ kích hoạt tài khoản mới, ưu tiên xử lý các hồ sơ tồn quá 48 giờ làm việc.`
    ]);

    return {
      appType: 'word',
      favicon: FAVICONS.word,
      title: `${picked.file} - Word`,
      html: `
        <div class="bd-root">
          <div class="bd-word-top">
            <div class="bd-excel-top-left">
              <span class="bd-word-icon">W</span>
              <span>${picked.file} - Word</span>
            </div>
            <div class="bd-excel-tabs"><span>File</span><span>Home</span><span>Insert</span><span>Layout</span><span>Review</span></div>
          </div>
          <div class="bd-word-ribbon"><span>Times New Roman</span><span>12</span><span><b>B</b> <i>I</i> <u>U</u></span><span>Normal</span><span>Heading 1</span></div>
          <div class="bd-word-canvas">
            <div class="bd-word-page ${compact ? 'compact' : ''}">
              <div class="bd-word-hdr">
                <span>Số: ${docNum}/2026/TTr-KH</span>
                <span>TP.HCM, ngày ${today}</span>
              </div>
              <div class="bd-word-title">${picked.heading}</div>
              <p style="margin:0 0 6px;">${picked.intro}</p>
              <div class="bd-word-sec">1. Nội dung trọng tâm thực hiện</div>
              <ul class="bd-word-list">
                ${bullets.slice(0, compact ? 3 : 5).map((b) => `<li>${b}</li>`).join('')}
              </ul>
              <div class="bd-word-sec">2. Kiến nghị &amp; Tiến độ</div>
              <p style="margin:0;">Kính đề nghị các bộ phận liên quan kiểm tra số liệu đính kèm và phản hồi ý kiến điều chỉnh chậm nhất trong ngày ${formatDateOffset(-2)} để tổng hợp trình duyệt.</p>
            </div>
          </div>
        </div>
      `
    };
  }

  // Template 6: Microsoft Outlook Corporate Email
  function buildTemplate6(compact) {
    const senders = ['Ban Kế hoạch Tổng hợp', 'Phòng Hỗ trợ Kinh doanh', 'Tổ Điều phối Vận hành', 'Nhóm Phân tích Dữ liệu'];
    const subjects = [
      'RE: Cập nhật tiến độ tổng hợp báo cáo tuần ' + randInt(44, 51),
      'FW: Lịch rà soát chỉ tiêu Q4/2026 và kế hoạch đầu tuần tới',
      'Thống nhất biểu mẫu đối soát số liệu định kỳ tháng 12',
      'Nhắc lịch gửi báo cáo tổng hợp trước 17:00 hôm nay'
    ];
    const subj = pick(subjects);
    const items = shuffle([
      `Cập nhật số liệu lũy kế đến 14:00 ngày ${formatDateOffset(0)} (đạt ${randInt(86, 108)}% kế hoạch tuần).`,
      `Kiểm tra lại danh sách ${randInt(8, 22)} đơn vị chưa hoàn tất xác nhận trên hệ thống.`,
      `Đính kèm file đối chiếu chi tiết theo từng khu vực để các đầu mối tiện theo dõi.`,
      `Cuộc họp rà soát nhanh dự kiến diễn ra lúc ${pick(['09:30', '14:00', '15:30'])} ngày ${formatDateOffset(-1)} qua Teams.`
    ]);

    return {
      appType: 'outlook',
      favicon: FAVICONS.outlook,
      title: `${subj} - Outlook`,
      html: `
        <div class="bd-root">
          <div class="bd-mail-top">
            <div class="bd-excel-top-left">
              <span class="bd-mail-icon">O</span>
              <span>Outlook - Inbox</span>
            </div>
            <div class="bd-excel-tabs"><span>New mail</span><span>Reply</span><span>Forward</span><span>Archive</span></div>
          </div>
          <div class="bd-mail-toolbar"><span>↩ Reply</span><span>↩ Reply all</span><span>↪ Forward</span><span>📎 1 attachment</span></div>
          <div class="bd-mail-body ${compact ? 'compact' : ''}">
            <div class="bd-mail-subj">${subj}</div>
            <div class="bd-mail-meta">
              <div><b>From:</b> ${pick(senders)} &lt;ops-planning@internal.local&gt;</div>
              <div><b>To:</b> All_Regional_Coordinators; Business_Support</div>
              <div><b>Sent:</b> ${formatDateOffset(0)} ${pick(['08:42', '10:15', '13:35', '15:08'])}</div>
            </div>
            <p style="margin:0 0 6px;">Kính gửi Anh/Chị đầu mối các khu vực,</p>
            <p style="margin:0 0 6px;">Phòng Kế hoạch xin gửi cập nhật nhanh một số đầu mục cần phối hợp triển khai trong tuần này:</p>
            <ul class="bd-word-list">
              ${items.slice(0, compact ? 3 : 4).map((x) => `<li>${x}</li>`).join('')}
            </ul>
            <p style="margin:6px 0 0;">Trân trọng cảm ơn sự phối hợp của Anh/Chị.<br><b>${pick(senders)}</b></p>
          </div>
        </div>
      `
    };
  }

  // Template 7: Meeting Minutes & Task Checklist Notes
  function buildTemplate7(compact) {
    const wk = randInt(44, 52);
    const tasks = shuffle([
      { done: true, txt: `Chốt bảng tổng hợp số liệu KV1–KV6 tuần ${wk - 1}` },
      { done: true, txt: `Gửi thông báo điều chỉnh lịch trực & báo cáo cuối tháng` },
      { done: false, txt: `Đối soát lại nhóm đơn vị còn thiếu xác nhận (${randInt(5, 14)} hồ sơ)` },
      { done: false, txt: `Hoàn thiện slide tổng kết kết quả quý gửi họp giao ban thứ Hai` },
      { done: false, txt: `Kiểm tra danh sách chỉ tiêu phân bổ tháng mới với Phòng Kế hoạch` },
      { done: true, txt: `Cập nhật bộ câu hỏi thường gặp cho đội ngũ hỗ trợ tuyến đầu` }
    ]);
    const fileName = `BienBan_HopGiaoBan_Tuan${wk}.txt`;

    return {
      appType: 'notes',
      favicon: FAVICONS.notes,
      title: `${fileName} - Notes`,
      html: `
        <div class="bd-root">
          <div class="bd-note-top">
            <div class="bd-excel-top-left">
              <span class="bd-note-icon">N</span>
              <span>${fileName}</span>
            </div>
            <div class="bd-excel-tabs"><span>File</span><span>Edit</span><span>View</span><span>Saved</span></div>
          </div>
          <div class="bd-note-body ${compact ? 'compact' : ''}">
            <div class="bd-note-h">BIÊN BẢN HỌP GIAO BAN TUẦN ${wk} (${formatDateOffset(0)})</div>
            ${tasks.slice(0, compact ? 5 : 6).map((t) => `
              <div class="bd-note-item">
                <span class="${t.done ? 'bd-note-done' : 'bd-note-todo'}">${t.done ? '[x]' : '[ ]'}</span>
                <span>${t.txt}</span>
              </div>
            `).join('')}
            <div style="margin-top:8px;color:#64748b;font-size:9.5px;"># Ghi chú: Kiểm tra lại số liệu tổng hợp trước 16:30.</div>
          </div>
        </div>
      `
    };
  }

  const BUILDERS = [
    buildTemplate1,
    buildTemplate2,
    buildTemplate3,
    buildTemplate4,
    buildTemplate5,
    buildTemplate6,
    buildTemplate7
  ];

  function generateRandom(options) {
    const compact = Boolean(options && options.compact);
    let idx = Math.floor(Math.random() * BUILDERS.length);
    if (idx === lastTemplateIdx) {
      idx = (idx + 1 + Math.floor(Math.random() * (BUILDERS.length - 1))) % BUILDERS.length;
    }
    lastTemplateIdx = idx;
    const result = BUILDERS[idx](compact);
    if (!result.appType) result.appType = 'excel';
    if (!result.favicon) result.favicon = FAVICONS.excel;
    if (result.appType === 'excel' && !result.title.endsWith(' - Excel')) {
      result.title = result.title + ' - Excel';
    }
    return result;
  }

  return {
    STYLE_CSS,
    FAVICONS,
    generateRandom
  };
})();
