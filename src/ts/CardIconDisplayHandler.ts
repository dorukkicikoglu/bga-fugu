import { Game } from "./Game";
import { BottomTooltipSection } from "./TooltipHandler";

//the FLIP below hands its transition to the icon through this custom property rather than an inline transition, so Game.scss can
//add the hover transitions next to it (.anchored-card-icon) and drop them under prefers-reduced-motion: an inline transition would beat both
const ICON_FLIP_TRANSITION_PROPERTY = '--icon-flip-transition';
const ICON_TOOLTIP_DELAY_MS = 400;

export abstract class CardIconDisplayHandler{
  protected iconsContainer: HTMLDivElement;
  private cards: CardInDiscard[];
  private isDisplaying = false;

  constructor(protected game: Game, initialCards: CardInDiscard[]) {
    this.cards = [...initialCards];
	}

  protected abstract shouldDisplay(): boolean;
  protected abstract getContainerId(): string;
  protected abstract getTitleClass(): string;
  protected abstract getTitleText(): string;
  protected abstract getIconClass(): string;
  protected getHideLink(): { linkHTML: string; onClick: () => void } | null{ return null; }
  protected setupCardIcon(cardIcon: HTMLDivElement, cardData: CardInDiscard): void{} //listeners on a new icon (eg. click or hover)
  protected getCardIconActionTooltip(): string | null{ return null; } //BGA's "what happens when I click" tooltip on every icon, already translated

  //re-evaluates shouldDisplay() and creates/tears down the container accordingly; subclasses must call
  //this once after their own construction is complete, and again whenever shouldDisplay()'s inputs change (eg. a preference)
  public refreshDisplay(){
    const shouldDisplayNow = this.shouldDisplay();
    if(shouldDisplayNow === this.isDisplaying)
      return;

    this.isDisplaying = shouldDisplayNow;

    if(!shouldDisplayNow){
      this.removeCardIconTooltips();
      this.iconsContainer?.remove();
      this.iconsContainer = null;
      return;
    }

    this.createIconsContainer();
  }

	private createIconsContainer(){
    const playerHandsContainer = document.querySelector('#player-hands-container');
    if(!playerHandsContainer)
      return;

    this.iconsContainer = document.createElement('div');
    this.iconsContainer.id = this.getContainerId();
    this.iconsContainer.classList.add('card-icons-display');
    this.iconsContainer.innerHTML = `<div class="container-title ${this.getTitleClass()}">${this.getTitleText()}</div>`;

    const hideLink = this.getHideLink();
    if(hideLink){
      const hideLinkElement = document.createElement('div');
      hideLinkElement.className = 'hide-cards-link';
      hideLinkElement.innerHTML = hideLink.linkHTML;
      hideLinkElement.addEventListener('click', hideLink.onClick);
      this.iconsContainer.appendChild(hideLinkElement);
    }

    playerHandsContainer.appendChild(this.iconsContainer);
    this.updateContainerOpacity();

    for(const cardData of this.cards)
      this.renderCardIcon(cardData);
  }

  private removeCardIconTooltips(){
    if(!this.iconsContainer || !this.getCardIconActionTooltip())
      return;

    for(const icon of Array.from(this.iconsContainer.querySelectorAll(`.${this.getIconClass()}[id]`)))
      this.game.tooltipHandler.removeTooltip(icon.id);
  }

  //in the bottom panel (Safari mobile), every icon shares one section: the panel's title, then what a tap does
  private getCardIconBottomTooltip(actionTooltip: string): BottomTooltipSection{
    return {
      key: this.getContainerId(),
      html: `<div class="bottom-tooltip-title">${this.getTitleText()}</div><div class="bottom-tooltip-text bottom-tooltip-action">${actionTooltip}</div>`,
    };
  }

  private updateContainerOpacity(){
    const hasCards = !!this.iconsContainer.querySelector('.a-card');
    this.showCardIconsContainer(hasCards);
  }

  public insertCardIcon(cardData: CardInDiscard){
    this.cards.push(cardData);

    if(!this.isDisplaying)
      return;

    this.renderCardIcon(cardData);
  }

  private renderCardIcon(cardData: CardInDiscard){
    const iconClass = this.getIconClass();
    const existingIcons = Array.from(this.iconsContainer.children).filter(child => child.classList.contains(iconClass)) as HTMLDivElement[];

    //FLIP: record where the existing icons are before the new one shifts the centered row, so they can
    //slide into their new spot instead of jumping there
    const previousLefts = new Map<HTMLDivElement, number>(existingIcons.map(icon => [icon, icon.getBoundingClientRect().left]));

    const cardIcon = document.createElement('div');
    cardIcon.className = `${iconClass} minimised-card-icon`;
    cardIcon.setAttribute('data-rank', String(cardData.rank));
    cardIcon.style.opacity = '0';

    const dummyCard = this.game.createCardDiv(cardData);
    cardIcon.appendChild(dummyCard);

    this.setupCardIcon(cardIcon, cardData);

    const nextHigherRankIcon = existingIcons.find(existingIcon => Number(existingIcon.getAttribute('data-rank')) > cardData.rank);

    if(nextHigherRankIcon)
      this.iconsContainer.insertBefore(cardIcon, nextHigherRankIcon);
    else
      this.iconsContainer.appendChild(cardIcon);

    this.updateContainerOpacity();

    //a card is anchored or discarded once, so its number makes a unique id, which BGA tooltips need
    const actionTooltip = this.getCardIconActionTooltip();
    if(actionTooltip){
      cardIcon.id = `${iconClass}-${cardData.card_id}`;
      this.game.tooltipHandler.addTooltip(cardIcon.id, '', actionTooltip, ICON_TOOLTIP_DELAY_MS, this.getCardIconBottomTooltip(actionTooltip));
    }

    //"transform 0s" rather than "none", which the stylesheet's transition lists can't hold next to other entries
    for(const icon of existingIcons){
      const deltaX = previousLefts.get(icon)! - icon.getBoundingClientRect().left;
      icon.style.setProperty(ICON_FLIP_TRANSITION_PROPERTY, 'transform 0s');
      icon.style.transform = deltaX ? `translateX(${deltaX}px)` : '';
    }

    requestAnimationFrame(() => requestAnimationFrame(() => {
      for(const icon of existingIcons){
        icon.style.setProperty(ICON_FLIP_TRANSITION_PROPERTY, 'transform 300ms ease');
        icon.style.transform = '';
      }
      cardIcon.style.setProperty(ICON_FLIP_TRANSITION_PROPERTY, 'opacity 300ms ease');
      cardIcon.style.opacity = '1';
    }));
  }

  public showCardIconsContainer(show: boolean){
    if(!this.iconsContainer)
      return;

    this.iconsContainer.style.opacity = show ? '1' : null;
  }
}
