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
  `;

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

  const BUILDERS = [buildTemplate1, buildTemplate2, buildTemplate3, buildTemplate4];

  function generateRandom(options) {
    const compact = Boolean(options && options.compact);
    let idx = Math.floor(Math.random() * BUILDERS.length);
    if (idx === lastTemplateIdx) {
      idx = (idx + 1 + Math.floor(Math.random() * (BUILDERS.length - 1))) % BUILDERS.length;
    }
    lastTemplateIdx = idx;
    return BUILDERS[idx](compact);
  }

  return {
    STYLE_CSS,
    generateRandom
  };
})();
