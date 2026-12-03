/* =====================================================
   SwipeHelp – Swipe Gesture Engine
   Touch + Mouse drag for card swiping
   ===================================================== */

class SwipeEngine {
  constructor({ cardSelector, onSwipeRight, onSwipeLeft, onSwipeUp, canSwipe, threshold = 80 }) {
    /* Return false to refuse a direction (the card snaps back) */
    this.canSwipe     = canSwipe || (() => true);
    this.cardSelector = cardSelector;
    this.onSwipeRight = onSwipeRight;
    this.onSwipeLeft  = onSwipeLeft;
    this.onSwipeUp    = onSwipeUp;
    this.threshold    = threshold;
    this.card         = null;
    this.startX = 0; this.startY = 0;
    this.currentX = 0; this.currentY = 0;
    this.isTouch = false;
    this.isDragging = false;
    this.isAnimating = false;
    this._bind();
  }

  _bind() {
    document.addEventListener('mousedown',  e => this._start(e.clientX, e.clientY, e.target, false));
    document.addEventListener('mousemove',  e => this._move(e.clientX, e.clientY));
    document.addEventListener('mouseup',    () => this._end());
    document.addEventListener('touchstart', e => { const t = e.touches[0]; this._start(t.clientX, t.clientY, e.target, true); }, { passive: true });
    document.addEventListener('touchmove',  e => { const t = e.touches[0]; this._move(t.clientX, t.clientY); },  { passive: true });
    document.addEventListener('touchend',   () => this._end());
    /* The browser took over the gesture (e.g. vertical scroll): put the card back */
    document.addEventListener('touchcancel', () => this._cancel());
  }

  _cancel() {
    if (!this.isDragging || !this.card) return;
    this.isDragging = false;
    this.card.style.transition = 'transform 0.2s ease';
    this._snapBack();
  }

  _getCard(el) {
    return el.closest(this.cardSelector);
  }

  _start(x, y, target, isTouch) {
    if (this.isAnimating) return;
    if (target.closest('button, a, input, textarea, select, details, summary, [data-no-swipe]')) return;
    const card = this._getCard(target);
    if (!card) return;
    this.card = card;
    this.startX = x;
    this.startY = y;
    this.currentX = 0;
    this.currentY = 0;
    this.isTouch = isTouch;
    this.isDragging = true;
    this.card.style.transition = 'none';
  }

  _move(x, y) {
    if (!this.isDragging || !this.card) return;
    this.currentX = x - this.startX;
    this.currentY = y - this.startY;

    const stampYes  = this.card.querySelector('.stamp-yes');
    const stampNo   = this.card.querySelector('.stamp-no');
    const stampSave = this.card.querySelector('.stamp-save');

    /* Allow upward mouse drag for Save for later without breaking mobile vertical scroll */
    const isUpwardDrag = !this.isTouch && this.currentY < -20 && Math.abs(this.currentY) > Math.abs(this.currentX) * 1.2;

    if (isUpwardDrag) {
      this.card.style.transform = `translateY(${this.currentY}px) scale(0.98)`;
      if (stampSave) stampSave.style.opacity = Math.min((-this.currentY - 20) / 60, 1);
      if (stampYes) stampYes.style.opacity = 0;
      if (stampNo)  stampNo.style.opacity  = 0;
      this.card.classList.add('swiping-up');
      this.card.classList.remove('swiping-right', 'swiping-left');
      return;
    }

    if (stampSave) stampSave.style.opacity = 0;
    this.card.classList.remove('swiping-up');

    const rotate = this.currentX * 0.07;
    this.card.style.transform = `translateX(${this.currentX}px) rotate(${rotate}deg)`;

    if (this.currentX > 20 && stampYes) {
      stampYes.style.opacity = Math.min((this.currentX - 20) / 60, 1);
      if (stampNo) stampNo.style.opacity = 0;
      this.card.classList.add('swiping-right');
      this.card.classList.remove('swiping-left');
    } else if (this.currentX < -20 && stampNo) {
      stampNo.style.opacity = Math.min((-this.currentX - 20) / 60, 1);
      if (stampYes) stampYes.style.opacity = 0;
      this.card.classList.add('swiping-left');
      this.card.classList.remove('swiping-right');
    } else {
      if (stampYes) stampYes.style.opacity = 0;
      if (stampNo)  stampNo.style.opacity  = 0;
      this.card.classList.remove('swiping-right', 'swiping-left');
    }
  }

  _end() {
    if (!this.isDragging || !this.card) return;
    this.isDragging = false;
    this.card.style.transition = 'transform 0.4s cubic-bezier(0.25, 0.46, 0.45, 0.94)';

    let direction = null;
    if (!this.isTouch && this.currentY < -this.threshold && Math.abs(this.currentY) > Math.abs(this.currentX) * 1.2) {
      direction = 'up';
    } else if (this.currentX > this.threshold) {
      direction = 'right';
    } else if (this.currentX < -this.threshold) {
      direction = 'left';
    }

    if (direction && this.canSwipe(direction, this.card)) this._flyOut(direction);
    else this._snapBack();
  }

  _flyOut(direction) {
    const card = this.card;
    this.isAnimating = true;
    if (direction === 'up') {
      const vh = window.innerHeight;
      card.style.transform = `translateY(${-vh * 1.1}px) scale(0.95)`;
    } else {
      const vw   = window.innerWidth;
      const tx   = direction === 'right' ? vw * 1.5 : -vw * 1.5;
      const rot  = direction === 'right' ? 30 : -30;
      card.style.transform = `translateX(${tx}px) rotate(${rot}deg)`;
    }
    setTimeout(() => {
      this.isAnimating = false;
      card.style.display = 'none';
      if (direction === 'right' && this.onSwipeRight) this.onSwipeRight(card);
      if (direction === 'left'  && this.onSwipeLeft)  this.onSwipeLeft(card);
      if (direction === 'up'    && this.onSwipeUp)    this.onSwipeUp(card);
    }, 380);
    this.card = null;
  }

  _snapBack() {
    const stampYes  = this.card.querySelector('.stamp-yes');
    const stampNo   = this.card.querySelector('.stamp-no');
    const stampSave = this.card.querySelector('.stamp-save');
    if (stampYes)  stampYes.style.opacity = 0;
    if (stampNo)   stampNo.style.opacity  = 0;
    if (stampSave) stampSave.style.opacity = 0;
    this.card.classList.remove('swiping-right', 'swiping-left', 'swiping-up');
    this.card.style.transform = 'translateX(0) translateY(0) rotate(0deg)';
    this.card = null;
  }

  /* Allow external trigger (button click or keyboard) */
  triggerSwipe(direction) {
    /* One action per card: ignore repeats while a card is leaving or being dragged */
    if (this.isAnimating || this.isDragging) return;
    const card = document.querySelector(this.cardSelector + ':not([style*="display: none"])');
    if (!card) return;
    if (!this.canSwipe(direction, card)) return;
    this.card = card;
    if (direction === 'up') {
      this.currentX = 0;
      this.currentY = -(this.threshold + 10);
    } else {
      this.currentX = direction === 'right' ? this.threshold + 10 : -(this.threshold + 10);
      this.currentY = 0;
    }
    this.card.style.transition = 'transform 0.4s cubic-bezier(0.25, 0.46, 0.45, 0.94)';
    this._flyOut(direction);
  }
}

