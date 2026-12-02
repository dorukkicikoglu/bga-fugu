import { Game } from "./Game";
import { CardIconDisplayHandler } from "./CardIconDisplayHandler";
import { ModalBoxHandler } from "./ModalBoxHandler";

const HIDE_CONFIRMATION_BOX_DURATION_MS = 5000;
const PRE_SCROLL_DELAY_MS = 300;
const SCROLL_TO_TOP_DURATION_MS = 400;
const POST_SCROLL_DELAY_MS = 100;

//"locate card": a click on an anchored card icon, or hovering it with a mouse, flashes the same card in its reef (the flash itself is
//.fugu-card-flash in Game.scss)
const CARD_FLASH_CLASS = 'fugu-card-flash';
const CARD_FLASH_ANIMATION_PREFIX = 'fugu-card-flash'; //both keyframes (pulsing, and the steady reduced-motion one) start with this
const LOCATE_SCROLL_MARGIN_PX = 24; //room kept around the card when scrolling to it, so its glow and lift aren't cut at the screen edge
const LOCATE_SCROLL_STABLE_FRAMES = 6; //the smooth scroll counts as finished once the card hasn't moved for this many frames...
const LOCATE_SCROLL_MAX_WAIT_MS = 1500; //...or after this long, whichever comes first
const HOVER_FLASH_INTENT_DELAY_MS = 200; //the pointer must stay on an icon this long before its card flashes, so sweeping across the panel flashes nothing
const HOVER_FLASH_MEDIA_QUERY = '(hover: hover) and (pointer: fine)'; //a real mouse: touch devices keep click only

export class AnchorCardsDisplayHandler extends CardIconDisplayHandler{
  private prefEnabled = false;
  private hideConfirmationBox: ModalBoxHandler | null = null;
  private locateRequestCounter = 0; //a newer request drops a flash still waiting for its scroll
  private flashingCard: HTMLDivElement | null = null; //one flash at a time: a new one stops the previous card's
  private flashEndListener: ((event: AnimationEvent) => void) | null = null;
  private hoveredIcon: HTMLDivElement | null = null;
  private hoverFlashTimeout: ReturnType<typeof setTimeout> | null = null;

  constructor(game: Game, initialCards: CardInDiscard[]){
    super(game, initialCards);
    this.refreshDisplay();
  }

  public setPrefEnabled(enabled: boolean){
    this.prefEnabled = enabled;
    this.refreshDisplay();
  }

  protected shouldDisplay(): boolean{ return !this.game.isSoloMode() && this.prefEnabled; }
  protected getContainerId(): string{ return 'anchored-card-icons-container'; }
  protected getTitleClass(): string{ return 'anchored-cards-title'; }
  protected getTitleText(): string{ return _('Anchored Cards'); }
  protected getIconClass(): string{ return 'anchored-card-icon'; }
  protected getCardIconActionTooltip(): string{ return _('Locate in reef'); }

  //click: scroll to the card if needed, then flash it (restarting a flash hover already played). hover, with a mouse only: flash
  //once per visit after the intent delay, never scrolling, so hovering never moves the page
  protected setupCardIcon(cardIcon: HTMLDivElement, cardData: CardInDiscard){
    cardIcon.addEventListener('click', () => {
      this.cancelHoverFlash(); //a click within the intent delay already flashes: the timer would restart it
      this.locateCard(cardData.card_id, true);
    });

    cardIcon.addEventListener('mouseenter', () => {
      if(!window.matchMedia(HOVER_FLASH_MEDIA_QUERY).matches)
        return;

      this.cancelHoverFlash();
      this.hoveredIcon = cardIcon;
      this.hoverFlashTimeout = setTimeout(() => {
        this.hoverFlashTimeout = null;
        if(this.hoveredIcon === cardIcon && cardIcon.isConnected)
          this.locateCard(cardData.card_id, false);
      }, HOVER_FLASH_INTENT_DELAY_MS);
    });

    cardIcon.addEventListener('mouseleave', () => {
      if(this.hoveredIcon !== cardIcon)
        return;

      this.hoveredIcon = null;
      this.cancelHoverFlash();
    });
  }

  private cancelHoverFlash(){
    if(this.hoverFlashTimeout)
      clearTimeout(this.hoverFlashTimeout);
    this.hoverFlashTimeout = null;
  }

  //card_id is the card's number and every number exists once, so the id alone finds the one reef (whoever's it is) holding
  //this card. the icon's own .a-card and flying clones carry the same id, hence the scoping. purely client side, no server action
  private locateCard(cardID: number, scrollToCard: boolean){
    const card = document.querySelector(`#player-hands-container .a-hand-container .cards-container .a-card[data-card-id="${cardID}"]:not(.cloned-card)`) as HTMLDivElement;
    if(!card)
      return;

    const requestID = ++this.locateRequestCounter;
    const topInset = this.getFixedTopInset();

    if(!scrollToCard || this.isFullyOnScreen(card, topInset)){
      this.flashCard(card);
      return;
    }

    //the margin keeps the card clear of BGA's fixed status bar and leaves room for the glow; scrollIntoView reads it
    card.style.scrollMargin = `${topInset + LOCATE_SCROLL_MARGIN_PX}px ${LOCATE_SCROLL_MARGIN_PX}px ${LOCATE_SCROLL_MARGIN_PX}px`;
    card.scrollIntoView({ behavior: this.prefersReducedMotion() ? 'auto' : 'smooth', block: 'nearest', inline: 'center' });

    this.waitForCardToSettle(card).then(() => {
      card.style.scrollMargin = '';
      if(requestID === this.locateRequestCounter)
        this.flashCard(card);
    });
  }

  //restarts the flash if it is already running: drop the class, force a reflow so the browser sees it gone, add it again.
  //the class also lifts the card's z-index over its neighbours (Game.scss), so removing it (on animationend, or when another
  //card's flash takes over) restores the resting one
  private flashCard(card: HTMLDivElement){
    if(this.flashingCard !== card)
      this.stopFlash();

    card.classList.remove(CARD_FLASH_CLASS);
    void card.offsetWidth;
    card.classList.add(CARD_FLASH_CLASS);

    if(this.flashingCard === card)
      return; //its animationend listener is already on

    //only animationend: a restart cancels the running animation, and a late animationcancel would strip the class off the new one
    this.flashingCard = card;
    this.flashEndListener = (event: AnimationEvent) => {
      if(event.target === card && event.animationName.startsWith(CARD_FLASH_ANIMATION_PREFIX))
        this.stopFlash();
    };
    card.addEventListener('animationend', this.flashEndListener);
  }

  private stopFlash(){
    if(!this.flashingCard)
      return;

    this.flashingCard.classList.remove(CARD_FLASH_CLASS);
    this.flashingCard.removeEventListener('animationend', this.flashEndListener);
    this.flashingCard = null;
    this.flashEndListener = null;
  }

  private isFullyOnScreen(card: HTMLDivElement, topInset: number): boolean{
    const rect = card.getBoundingClientRect();
    return rect.top >= topInset && rect.bottom <= window.innerHeight && rect.left >= 0 && rect.right <= window.innerWidth;
  }

  //how much of the viewport's top BGA's status bar covers once it sticks while scrolling (0 when it scrolls with the page)
  private getFixedTopInset(): number{
    const pageTitle = document.getElementById('page-title');
    if(!pageTitle)
      return 0;

    const position = getComputedStyle(pageTitle).position;
    if(position !== 'fixed' && position !== 'sticky')
      return 0;

    return Math.max(0, pageTitle.getBoundingClientRect().bottom);
  }

  //a smooth scroll gives no reliable end event everywhere (no scrollend on older Safari), so watch the card itself until it stops moving
  private waitForCardToSettle(card: HTMLDivElement): Promise<void>{
    return new Promise(resolve => {
      const startTime = performance.now();
      let lastTop = NaN, lastLeft = NaN, stableFrames = 0;

      const step = (now: number) => {
        const rect = card.getBoundingClientRect();
        stableFrames = (rect.top === lastTop && rect.left === lastLeft) ? stableFrames + 1 : 0;
        lastTop = rect.top;
        lastLeft = rect.left;

        if(stableFrames >= LOCATE_SCROLL_STABLE_FRAMES || now - startTime >= LOCATE_SCROLL_MAX_WAIT_MS)
          resolve();
        else
          requestAnimationFrame(step);
      };

      requestAnimationFrame(step);
    });
  }


  protected getHideLink(){
    return {
      linkHTML: '<u>' + _('Hide') + '</u> &nbsp; <i class="fa6 fa-times-circle"></i>',
      onClick: () =>{
        this.game.prefHandler.disableAnchorPreference();
        this.game.bga.gameui.wait(PRE_SCROLL_DELAY_MS)
          .then(() => this.scrollToTop(SCROLL_TO_TOP_DURATION_MS))
          .then(() => this.game.bga.gameui.wait(POST_SCROLL_DELAY_MS))
          .then(() => this.showHideConfirmationBox());
      }
    };
  }

  private scrollToTop(durationMs: number): Promise<void>{
    return new Promise(resolve => {
      const startY = window.scrollY;
      if(startY === 0){
        resolve();
        return;
      }

      const startTime = performance.now();

      const step = (now: number) => {
        const progress = Math.min((now - startTime) / durationMs, 1);
        const eased = 1 - Math.pow(1 - progress, 2);
        window.scrollTo(0, startY * (1 - eased));

        if(progress < 1)
          requestAnimationFrame(step);
        else
          resolve();
      };

      requestAnimationFrame(step);
    });
  }

  private showHideConfirmationBox(){
    this.hideConfirmationBox?.destroy();
    this.hideConfirmationBox = null;

    const menuWheel = document.querySelector('#ingame_menu_wheel') as HTMLElement;
    if(!menuWheel)
      return;

    const messageHTML = bga_format(_('You can display *Anchored Cards* again from this menu'), { '*': (t) => `<b>${t}</b>` });
    const contentHTML = `${messageHTML}<br><span class="modal-box-undo-link">${_('Undo')}</span>`;

    this.hideConfirmationBox = new ModalBoxHandler(this.game, menuWheel, contentHTML, true, true, true, HIDE_CONFIRMATION_BOX_DURATION_MS, () => {
      this.hideConfirmationBox = null;
    });

    this.hideConfirmationBox.getElement().querySelector('.modal-box-undo-link').addEventListener('click', () => {
      this.game.prefHandler.enableAnchorPreference();
      this.hideConfirmationBox?.destroy();
      this.hideConfirmationBox = null;
    });
  }

  private prefersReducedMotion(): boolean{ return window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
}
