const DEFAULT_BOOK = {
  pdfUrl: 'assets/sach.pdf',
  title: 'Cẩm Nang Phụ Huynh',
  description: 'Đồng hành cùng hành trình học CK của con'
};

if (window.pdfjsLib) {
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
}

let pageFlip = null;
let soundEnabled = true;
let currentPagesMeta = [];

// Biến điều khiển Zoom & Kéo (Pan)
let zoomLevel = 1;
const MIN_ZOOM = 1;
const MAX_ZOOM = 2.4;
const ZOOM_STEP = 0.35;
let panX = 0;
let panY = 0;
let isDragging = false;
let startDragX = 0;
let startDragY = 0;

// Biến chống lật vọt trang khi lăn chuột giữa
let lastWheelTime = 0;

// Khóa lưu trữ trong trình duyệt (localStorage)
const STORAGE_KEY_LAST_PAGE = 'flipbook_last_page_' + DEFAULT_BOOK.pdfUrl;
const STORAGE_KEY_BOOKMARKS = 'flipbook_bookmarks_' + DEFAULT_BOOK.pdfUrl;
let savedBookmarks = JSON.parse(localStorage.getItem(STORAGE_KEY_BOOKMARKS) || '[]');

function showToast(text) {
  const toast = document.getElementById('toastMsg');
  toast.textContent = text;
  toast.classList.add('show');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toast.classList.remove('show'), 2000);
}

// Âm thanh lật giấy
function playFlipSound() {
  if (!soundEnabled) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const duration = 0.2;
    const bufferSize = ctx.sampleRate * duration;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    for (let i = 0; i < bufferSize; i++) {
      const envelope = Math.sin((i / bufferSize) * Math.PI);
      data[i] = (Math.random() * 2 - 1) * envelope * 0.22;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(950, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(2400, ctx.currentTime + duration);
    filter.Q.value = 1.4;

    noise.connect(filter);
    filter.connect(ctx.destination);
    noise.start();
  } catch (e) {}
}

// Cập nhật Zoom & Di chuyển khung sách
function applyTransform() {
  const wrapper = document.getElementById('stageWrapper');
  const viewport = document.getElementById('stageViewport');
  if (zoomLevel <= 1) {
    zoomLevel = 1;
    panX = 0;
    panY = 0;
    viewport.classList.remove('zoomed');
  } else {
    viewport.classList.add('zoomed');
  }
  wrapper.style.transform = `translate3d(${panX}px, ${panY}px, 0) scale(${zoomLevel})`;
  document.getElementById('zoomBadge').textContent = `${Math.round(zoomLevel * 100)}%`;
}

function zoomIn() {
  zoomLevel = Math.min(MAX_ZOOM, +(zoomLevel + ZOOM_STEP).toFixed(2));
  applyTransform();
}

function zoomOut() {
  zoomLevel = Math.max(MIN_ZOOM, +(zoomLevel - ZOOM_STEP).toFixed(2));
  applyTransform();
}

// Khởi tạo StPageFlip với thông số lật mượt
function initFlipbook(startPage = 0) {
  const bookEl = document.getElementById('flipbook');
  const pages = bookEl.querySelectorAll('.page');
  if (!pages.length) return;

  const isMobile = window.innerWidth <= 768;
  const vh = window.innerHeight;
  const vw = window.innerWidth;

  let pageHeight, pageWidth;
  if (isMobile) {
    pageWidth = Math.min(vw * 0.88, 400);
    pageHeight = Math.round(pageWidth * 1.41);
  } else {
    pageHeight = Math.min(Math.max(vh * 0.8, 440), 700);
    pageWidth = Math.round(pageHeight * 0.71);
  }

  const PageFlipClass = (window.St && window.St.PageFlip) || window.PageFlip;
  pageFlip = new PageFlipClass(bookEl, {
    width: pageWidth,
    height: pageHeight,
    size: 'fixed',
    minWidth: 260,
    maxWidth: 900,
    minHeight: 360,
    maxHeight: 1000,
    maxShadowOpacity: 0.4,
    showCover: true,
    usePortrait: isMobile,
    mobileScrollSupport: false,
    useMouseEvents: true,
    swipeDistance: 25,
    flippingTime: 650, // Tốc độ lật mượt, không bị trễ
    startPage: startPage
  });

  pageFlip.loadFromHTML(pages);

  pageFlip.on('flip', (e) => {
    playFlipSound();
    const currentIndex = e.data;
    localStorage.setItem(STORAGE_KEY_LAST_PAGE, currentIndex);
    updatePageIndicator();
    updateBookmarkButtonState();
  });

  updatePageIndicator();
  updateBookmarkButtonState();
}

// Đọc PDF chất lượng cao
async function loadPdfFromArrayBuffer(arrayBuffer, fileName) {
  const loader = document.getElementById('loaderOverlay');
  const loaderText = document.getElementById('loaderText');
  loader.style.display = 'flex';

  try {
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const totalPages = pdf.numPages;

    document.getElementById('bookTitle').textContent = fileName;

    const stage = document.getElementById('stageWrapper');
    stage.innerHTML = '<div id="flipbook" class="book-container"></div>';
    const container = document.getElementById('flipbook');
    currentPagesMeta = [];

    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      loaderText.textContent = `Đang tải trang ${pageNum} / ${totalPages}...`;
      const page = await pdf.getPage(pageNum);
      // Scale 2.0 giúp chữ sắc nét ngay cả khi phóng to 200%
      const viewport = page.getViewport({ scale: 2.0 });

      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      canvas.height = viewport.height;
      canvas.width = viewport.width;

      await page.render({ canvasContext: context, viewport: viewport }).promise;

      const imgEl = document.createElement('img');
      imgEl.src = canvas.toDataURL('image/jpeg', 0.88);

      const pageDiv = document.createElement('div');
      pageDiv.className = 'page';
      if (pageNum === 1 || pageNum === totalPages) {
        pageDiv.setAttribute('data-density', 'hard');
      }
      pageDiv.appendChild(imgEl);
      container.appendChild(pageDiv);

      currentPagesMeta.push({
        index: pageNum - 1,
        title: `Trang ${pageNum}`,
        thumbUrl: canvas.toDataURL('image/jpeg', 0.35)
      });
    }

    // Khôi phục trang đọc dở lần trước (nếu có)
    const savedLastPage = parseInt(localStorage.getItem(STORAGE_KEY_LAST_PAGE) || '0', 10);
    const validStartPage = savedLastPage >= 0 && savedLastPage < totalPages ? savedLastPage : 0;

    initFlipbook(validStartPage);
    renderNavigationUI();

    if (validStartPage > 0) {
      showToast(`Đã mở lại trang ${validStartPage + 1} bạn đọc lần trước`);
    }
  } catch (err) {
    alert('Không thể mở file PDF: ' + (err.message || err));
  } finally {
    loader.style.display = 'none';
  }
}

// Quản lý Lưu / Đánh dấu trang (Bookmark)
function toggleCurrentPageBookmark() {
  if (!pageFlip) return;
  const currentIdx = pageFlip.getCurrentPageIndex();
  const existsIdx = savedBookmarks.indexOf(currentIdx);

  if (existsIdx > -1) {
    savedBookmarks.splice(existsIdx, 1);
    showToast(`Đã bỏ lưu trang ${currentIdx + 1}`);
  } else {
    savedBookmarks.push(currentIdx);
    savedBookmarks.sort((a, b) => a - b);
    showToast(`Đã lưu trang ${currentIdx + 1}`);
  }

  localStorage.setItem(STORAGE_KEY_BOOKMARKS, JSON.stringify(savedBookmarks));
  updateBookmarkButtonState();
  renderSavedBookmarksList();
}

function updateBookmarkButtonState() {
  if (!pageFlip) return;
  const currentIdx = pageFlip.getCurrentPageIndex();
  const btn = document.getElementById('btnBookmarkPage');
  btn.classList.toggle('bookmarked', savedBookmarks.includes(currentIdx));
}

function renderSavedBookmarksList() {
  const listEl = document.getElementById('savedPagesList');
  listEl.innerHTML = '';
  if (!savedBookmarks.length) {
    listEl.innerHTML = '<span style="font-size:12px; color:#64748b;">Chưa có trang nào được lưu</span>';
    return;
  }

  savedBookmarks.forEach((pageIdx) => {
    const chip = document.createElement('div');
    chip.className = 'saved-chip';
    chip.innerHTML = `<span>Trang ${pageIdx + 1}</span>`;
    chip.onclick = () => flipToPage(pageIdx);
    listEl.appendChild(chip);
  });
}

function renderNavigationUI() {
  const tocList = document.getElementById('tocDrawerItems');
  const gridContent = document.getElementById('gridContent');
  tocList.innerHTML = '';
  gridContent.innerHTML = '';

  renderSavedBookmarksList();

  currentPagesMeta.forEach((item) => {
    const row = document.createElement('div');
    row.className = 'toc-drawer-item';
    row.innerHTML = `<span>${item.title}</span><span style="color:#94a3b8">${item.index + 1}</span>`;
    row.onclick = () => flipToPage(item.index);
    tocList.appendChild(row);

    const card = document.createElement('div');
    card.className = 'thumb-card';
    card.onclick = () => flipToPage(item.index);
    card.innerHTML = `
      <div class="thumb-preview"><img src="${item.thumbUrl}" alt="Trang ${item.index + 1}"/></div>
      <div style="font-size:12px; color:#d4d4d8;">Trang ${item.index + 1}</div>
    `;
    gridContent.appendChild(card);
  });
}

function flipToPage(pageIndex) {
  if (!pageFlip) return;
  if (zoomLevel > 1) {
    zoomLevel = 1;
    applyTransform();
  }
  pageFlip.flip(pageIndex);
  document.getElementById('tocDrawer').classList.remove('open');
  document.getElementById('gridModal').classList.remove('open');
}

function updatePageIndicator() {
  if (!pageFlip) return;
  const current = pageFlip.getCurrentPageIndex() + 1;
  const total = pageFlip.getPageCount();
  document.getElementById('pageIndicator').textContent = `${current} / ${total}`;
}

// --- SỰ KIỆN LĂN CHUỘT GIỮA (Chuyển trang hoặc Zoom) ---
window.addEventListener('wheel', (e) => {
  if (document.getElementById('gridModal').classList.contains('open')) return;
  if (document.getElementById('tocDrawer').classList.contains('open')) return;

  // Giữ phím Ctrl + lăn chuột -> Phóng to / Thu nhỏ
  if (e.ctrlKey) {
    e.preventDefault();
    if (e.deltaY < 0) zoomIn();
    else zoomOut();
    return;
  }

  // Nếu đang phóng to -> Lăn chuột để cuộn lên/xuống trang
  if (zoomLevel > 1) {
    panY -= e.deltaY * 0.6;
    applyTransform();
    return;
  }

  // Ở chế độ bình thường -> Lăn chuột giữa để lật trang (có khóa chống trôi nhanh 320ms)
  const now = Date.now();
  if (now - lastWheelTime < 320 || !pageFlip) return;
  lastWheelTime = now;

  if (e.deltaY > 0) {
    pageFlip.flipNext();
  } else if (e.deltaY < 0) {
    pageFlip.flipPrev();
  }
}, { passive: false });

// --- SỰ KIỆN KÉO DI CHUYỂN KHI ĐANG PHÓNG TO ---
const stageViewport = document.getElementById('stageViewport');
const stageWrapper = document.getElementById('stageWrapper');

stageViewport.addEventListener('mousedown', (e) => {
  if (zoomLevel <= 1) return;
  isDragging = true;
  startDragX = e.clientX - panX;
  startDragY = e.clientY - panY;
  stageWrapper.classList.add('dragging');
});

window.addEventListener('mousemove', (e) => {
  if (!isDragging) return;
  panX = e.clientX - startDragX;
  panY = e.clientY - startDragY;
  applyTransform();
});

window.addEventListener('mouseup', () => {
  isDragging = false;
  stageWrapper.classList.remove('dragging');
});

// --- CÁC NÚT ĐIỀU KHIỂN ---
document.getElementById('prevBtn').onclick = () => pageFlip && pageFlip.flipPrev();
document.getElementById('nextBtn').onclick = () => pageFlip && pageFlip.flipNext();
document.getElementById('btnZoomIn').onclick = zoomIn;
document.getElementById('btnZoomOut').onclick = zoomOut;
document.getElementById('btnBookmarkPage').onclick = toggleCurrentPageBookmark;

document.getElementById('bookmarkTab').onclick = () => {
  renderSavedBookmarksList();
  document.getElementById('tocDrawer').classList.add('open');
};
document.getElementById('closeToc').onclick = () => document.getElementById('tocDrawer').classList.remove('open');

document.getElementById('btnGrid').onclick = () => document.getElementById('gridModal').classList.add('open');
document.getElementById('closeGrid').onclick = () => document.getElementById('gridModal').classList.remove('open');

document.getElementById('btnFullscreen').onclick = () => {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch(() => {});
  } else {
    document.exitFullscreen().catch(() => {});
  }
};

document.getElementById('btnSound').onclick = () => {
  soundEnabled = !soundEnabled;
  document.getElementById('btnSound').classList.toggle('active', soundEnabled);
  document.getElementById('iconSoundOn').style.display = soundEnabled ? 'block' : 'none';
  document.getElementById('iconSoundOff').style.display = soundEnabled ? 'none' : 'block';
};

document.addEventListener('keydown', (e) => {
  if (!pageFlip) return;
  if (e.key === 'ArrowRight') pageFlip.flipNext();
  if (e.key === 'ArrowLeft') pageFlip.flipPrev();
});

// Khởi chạy cuốn sách mặc định
window.addEventListener('DOMContentLoaded', async () => {
  document.getElementById('bookDesc').textContent = DEFAULT_BOOK.description;
  try {
    const response = await fetch(DEFAULT_BOOK.pdfUrl);
    if (!response.ok) {
      throw new Error(`Không tìm thấy file "${DEFAULT_BOOK.pdfUrl}" (Lỗi ${response.status}).`);
    }
    const arrayBuffer = await response.arrayBuffer();
    await loadPdfFromArrayBuffer(arrayBuffer, DEFAULT_BOOK.title);
  } catch (err) {
    alert(err.message);
    console.error(err);
  }
});
// --- XỬ LÝ NÚT TẢI FILE PDF TỪ MÁY TÍNH ---
const btnUpload = document.getElementById('btnUpload');
const pdfInput = document.getElementById('pdfInput');

if (btnUpload && pdfInput) {
  btnUpload.onclick = () => pdfInput.click();

  pdfInput.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    try {
      const cleanName = file.name.replace(/\.pdf$/i, '');
      const buffer = await file.arrayBuffer();
      await loadPdfFromArrayBuffer(buffer, cleanName);
      showToast(`Đã mở sách: ${cleanName}`);
    } catch (err) {
      alert('Không thể tải file PDF này: ' + (err.message || err));
    } finally {
      e.target.value = '';
    }
  });
}