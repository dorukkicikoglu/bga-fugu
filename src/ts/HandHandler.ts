import { Game } from "./Game";
import { PlayerHandler } from "./PlayerHandler";

export class HandHandler{
    private static readonly MOBILE_HAND_SPAN_PERCENT = 99; //cards should span 98%-100% of the container's width
    private static readonly FACEDOWN_TO_FACEUP_OVERLAP_RATIO = 1.8; //facedown cards can overlap more since they don't need to stay readable
    private static readonly MIN_CLICKABLE_CARD_PERCENT = 1; //facedown cards are clickable, so at least this much of one must stay uncovered
    private static readonly CONTRACTED_VISIBLE_CARD_PERCENT = 10; //my reef counts as too contracted once any card shows less than this much of its own width
    private static readonly CONTRACTED_SHIFT_CARD_PERCENT = 10; //...and then its facedown cards move this much of the card height further from the other row, see .reef-contracted in Game.scss
    private static readonly AVATAR_SIZE = 184; //BGA serves avatars at 32, 50, 92 and 184 px: the board's 32 would blur in the Reef title circle
    private static readonly LIGHT_COLOR_LUMINANCE = 0.3; //relative luminance above which white text on the color falls under a 3:1 contrast: the avatar initial gets dark text instead
    //the score pill's star and preview arrow are drawn, not typed: Roboto has neither ★ nor →, and each platform's fallback font
    //sets them at its own size and height (low and small on Android). viewBoxes are tight to the shapes, so the CSS size is the
    //ink size ($score-pill-star-height, $score-pill-arrow-width in Game.scss); currentColor follows the pill's text color
    private static readonly SCORE_STAR_SVG = '<svg viewBox="0 0 19.02 18.09" aria-hidden="true" focusable="false"><path d="M9.51 0.00 11.98 6.60 19.02 6.91 13.51 11.30 15.39 18.09 9.51 14.20 3.63 18.09 5.52 11.30 0.00 6.91 7.04 6.60Z" fill="currentColor"/></svg>';
    private static readonly SCORE_ARROW_SVG = '<svg viewBox="0 0 16 10" aria-hidden="true" focusable="false"><path d="M1 5H15M10.5 1L15 5L10.5 9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    private handContainer: HTMLDivElement;
    private cardsContainer: HTMLDivElement;
    private isMyHand: boolean = false;
    private mobileSpacingApplied: boolean = false;
    private resizeDebounceTimeout: ReturnType<typeof setTimeout> | null = null;
    private isContracted: boolean = false;
    private gameEnded: boolean = false;

    constructor(private game: Game, private owner: PlayerHandler, private handData: CardInHand[]) {
        // ensure hand container exists in DOM (vanilla JS)
        const parent = document.querySelector('#player-hands-container');
        if (parent) {
            this.handContainer = document.createElement('div');
            this.handContainer.className = 'a-hand-container';
            this.handContainer.setAttribute('data-owner-id', `${this.owner.getPlayerID()}`);
            this.handContainer.style.setProperty('--hand-owner-color', '#' + this.owner.getPlayerColor());
            this.handContainer.setAttribute('data-light-owner-color', HandHandler.isLightColor(this.owner.getPlayerColor()) ? 'true' : 'false');

            const handTitleText = _('{$playerName}\'s Reef').replace('{$playerName}', this.owner.getPlayerName());
            //the avatar or the title, whichever the "Show players as" preference picks (PrefHandler, an attribute on
            //#player-hands-container), is one button: a click switches every Reef's title
            this.handContainer.innerHTML = `
                <div class="my-hand-title">
                    <i class="passed-indicator fa6 fa-ban"></i>
                    <span class="reef-player" id="reef-player-${this.owner.getPlayerID()}" role="button" tabindex="0">
                        <span class="reef-player-avatar"></span>
                        <div class="my-hand-title-text">${handTitleText}</div>
                    </span>
                </div>
                <span class="reef-score-pill" id="reef-score-pill-${this.owner.getPlayerID()}"><span class="reef-score-star">${HandHandler.SCORE_STAR_SVG}</span><span class="reef-score-value"></span><span class="reef-score-preview-part reef-score-preview-part-empty"><span class="reef-score-arrow">${HandHandler.SCORE_ARROW_SVG}</span><span class="reef-score-preview-value"></span></span></span>
                <div class="cards-container"></div>
            `;
            this.fillAvatar(this.handContainer.querySelector('.reef-player-avatar') as HTMLSpanElement);

            const playerButton = this.handContainer.querySelector('.reef-player') as HTMLSpanElement;
            playerButton.addEventListener('click', () => this.game.prefHandler?.togglePlayersDisplay());
            playerButton.addEventListener('keydown', (event: KeyboardEvent) => {
                if(event.key !== 'Enter' && event.key !== ' ')
                    return;
                event.preventDefault(); //no page scroll on Space
                this.game.prefHandler?.togglePlayersDisplay();
            });

            parent.appendChild(this.handContainer);
        }

        this.cardsContainer = (this.handContainer && this.handContainer.querySelector('.cards-container')) as HTMLDivElement;
        this.cardsContainer.style.setProperty('--reef-contracted-shift', (HandHandler.CONTRACTED_SHIFT_CARD_PERCENT / 100).toString());
        this.cardsContainer.addEventListener('click', (event: Event) => { this.cardsContainerClicked(event); });

        this.displayHand();
    }

    //called by Game.onScreenWidthChange (BGA's resize hook, covers orientation changes too) since screen dimensions
    //can change without this hand's contents changing, so spacing needs recomputing on its own trigger too
    public recomputeMobileCardSpacing(){
        if(!this.game.isMobile()){
            for(let card of Array.from(this.cardsContainer.querySelectorAll('.a-card')) as HTMLDivElement[]){
                card.style.marginLeft = null;
                card.style.marginRight = null;
            }
            this.refreshContractedShift();
            return;
        }

        if(this.resizeDebounceTimeout)
            clearTimeout(this.resizeDebounceTimeout);

        this.resizeDebounceTimeout = setTimeout(() => this.applyMobileCardSpacing(), 100);
    }

    private displayHand(): void{
        this.cardsContainer.innerHTML = ''; // Clear existing cards

        for(let cardData of this.handData)
            this.insertCardToHand(cardData);

        this.updateMobileCardSpacing();
    }

    private insertCardToHand(cardData){ 
        let aCard = this.game.createCardDiv(cardData);
        
        aCard.setAttribute('data-state-in-hand', cardData.state_in_hand);
        aCard.setAttribute('data-location-in-hand', cardData.location_in_hand);

        aCard.style.zIndex = cardData.location_in_hand.toString();

        this.cardsContainer.appendChild(aCard);
    }

    //the owner's avatar at a bigger size than the player board's, so it stays sharp in the title circle: BGA's own
    //bga.players.getPlayerAvatarUrl() when the framework provides it, then the board avatar (#avatar_<id>, there on setup for
    //players, spectators and replays alike) with its size suffix swapped, then the board's own src. With no avatar at all,
    //the name's initial on the owner's color, so every Reef can still show a circle
    private fillAvatar(avatarContainer: HTMLSpanElement): void{
        const boardAvatar = document.getElementById('avatar_' + this.owner.getPlayerID());
        const boardSource = boardAvatar instanceof HTMLImageElement ? boardAvatar.getAttribute('src') : null;
        const sources = [
            this.getOfficialAvatarUrl(),
            boardSource ? boardSource.replace(/_(32|50|92)(\.\w+)(?=$|\?)/, '_' + HandHandler.AVATAR_SIZE + '$2') : null,
            boardSource,
        ].filter((source, index, all) => source && all.indexOf(source) === index);

        if(sources.length === 0){
            this.showAvatarInitial(avatarContainer);
            return;
        }

        const image = document.createElement('img');
        image.className = 'reef-player-avatar-image';
        image.alt = this.owner.getPlayerName();
        image.draggable = false;
        let sourceIndex = 0;
        image.addEventListener('error', () => {
            sourceIndex++;
            if(sourceIndex < sources.length)
                image.setAttribute('src', sources[sourceIndex]);
            else{
                image.remove();
                this.showAvatarInitial(avatarContainer);
            }
        });
        image.setAttribute('src', sources[0]);
        avatarContainer.appendChild(image);
    }

    private getOfficialAvatarUrl(): string | null{
        const bgaPlayers = this.game.bga.players;
        if(!bgaPlayers || typeof bgaPlayers.getPlayerAvatarUrl !== 'function')
            return null;

        try {
            return bgaPlayers.getPlayerAvatarUrl(this.owner.getPlayerID(), HandHandler.AVATAR_SIZE) || null;
        } catch (e) {
            console.warn('bga.players.getPlayerAvatarUrl failed, using the player board avatar', e);
            return null;
        }
    }

    private showAvatarInitial(avatarContainer: HTMLSpanElement): void{
        avatarContainer.classList.add('reef-player-avatar-initial');
        avatarContainer.textContent = Array.from(this.owner.getPlayerName())[0]?.toUpperCase() ?? '';
    }

    private static isLightColor(hexColor: string): boolean{
        const channels = [0, 2, 4].map(offset => parseInt(hexColor.substring(offset, offset + 2), 16) / 255);
        const [red, green, blue] = channels.map(channel => channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4));
        return 0.2126 * red + 0.7152 * green + 0.0722 * blue > HandHandler.LIGHT_COLOR_LUMINANCE;
    }

    public setHandTitle(title: string): void{
        const titleElement = this.handContainer.querySelector('.my-hand-title-text');
        if(titleElement)
            titleElement.textContent = title;
    }

    private cardsContainerClicked(event: Event){
        if(!this.isMyHand)
            return;

        if(!this.game.bga.players.isCurrentPlayerActive())
            return;

        if(!['PlayerTurn'].includes(this.game.getGameStateName()))
            return;

        if(this.game.bga.gameui.isInterfaceLocked())
            return;

        if(!(event.target as HTMLElement).classList.contains('a-card'))
            return;
        
        if((event.target as HTMLDivElement).getAttribute('data-state-in-hand') !== 'facedown')
            return;

        this.handCardClicked(event.target as HTMLDivElement);  
    }

    private handCardClicked(cardDiv: HTMLDivElement){
        const selectedCardClass = 'selected-hand-card';
        const cardWasAlreadySelected: boolean = cardDiv.classList.contains(selectedCardClass);
        this.cardsContainer.querySelectorAll('div.a-card').forEach((card) => card.classList.remove(selectedCardClass));
        
        if(cardWasAlreadySelected){
            this.game.centerHandler.cardsUnselected();
            return;
        }

        cardDiv.classList.add(selectedCardClass);
        this.game.centerHandler.checkBothCardsSelected(cardDiv);
    }

    public async animateCardSwap(handCardLocation: number, cardInCenter: CardInCenter, cardInHand: CardInHand, newStateInHand: CardStateInHand){
        const centerContainer = this.game.centerHandler.getCenterContainer();
        const cardsContainer: HTMLDivElement = this.getHandContainer().querySelector('.cards-container');
        centerContainer.querySelectorAll('.a-card.selected-center-card').forEach(element => element.classList.remove('selected-center-card'));
        cardsContainer.querySelectorAll('.a-card.selected-hand-card').forEach(element => element.classList.remove('selected-hand-card'));

        const centerCard = centerContainer.querySelector(`[data-card-id="${cardInCenter.card_id}"]`) as HTMLDivElement;
        const handCard = cardsContainer.querySelector(`[data-location-in-hand="${handCardLocation}"]`) as HTMLDivElement;
        const handCardClone = this.game.createCardDiv(cardInHand);
        handCardClone.classList.add('cloned-card');

        if(!centerCard || !handCard || !handCardClone)
            return;

        this.game.centerHandler.fadeOutIcon(centerCard); //this card is about to fly out to the hand; its icon shouldn't linger over the empty slot mid-animation

        //both clones fly inside the shared animation layer rather than inside a row, so they stay above every reef
        //and the center row they cross; they only get placed into their final row once they've landed (see below)
        const centerCardClone = this.game.cloneCard(centerCard);
        const animationLayer = this.game.getCardAnimationLayer();
        animationLayer.appendChild(centerCardClone);
        animationLayer.appendChild(handCardClone);

        //the cards that rest on top of this slot (higher z-index in the same reef) are lifted just above the layer for the
        //whole swap, so the incoming card slides in under them, and the outgoing one lifts off from under them, exactly as
        //they stack at rest - otherwise the card would pop beneath its right-hand neighbours the moment it lands
        const layerZIndex = parseInt(getComputedStyle(animationLayer).zIndex);
        const liftedCards = (Array.from(cardsContainer.querySelectorAll('.a-card:not(.cloned-card)')) as HTMLDivElement[])
            .filter(card => parseInt(card.style.zIndex) > parseInt(handCard.style.zIndex))
            .map(card => ({ card, restingZIndex: card.style.zIndex }));
        liftedCards.forEach(({ card, restingZIndex }) => card.style.zIndex = (layerZIndex + 1 + parseInt(restingZIndex)).toString());

        centerCardClone.style.margin = '0';
        handCardClone.style.margin = '0';

        //measure each clone's destination up front, while no transition is set yet, so placeOnObject's reset to 0,0
        //can't kick off a stray transition and the start position below is applied instantly, without a jump
        this.game.placeOnObject(centerCardClone, handCard);
        this.game.placeOnObject(handCardClone, centerCard);
        const centerCardCloneTarget = { top: centerCardClone.style.top, left: centerCardClone.style.left };
        const handCardCloneTarget = { top: handCardClone.style.top, left: handCardClone.style.left };

	    this.game.placeOnObject(centerCardClone, centerCard);
	    this.game.placeOnObject(handCardClone, handCard);

        centerCard.style.opacity = '0';
        handCard.style.opacity = '0';

        const pullUpAnimTime = 200;
        centerCardClone.style.transition = `top ${pullUpAnimTime}ms ease`;
	    centerCardClone.style.top = `${parseFloat(centerCardClone.style.top || '0') - 20}px`;

        await this.game.bga.gameui.wait(pullUpAnimTime + 50);

        const cardMoveAnimTime = 700;
        centerCardClone.style.transition = `inset ${cardMoveAnimTime}ms ease, transform ${cardMoveAnimTime}ms ease`;
        handCardClone.style.transition = `inset ${cardMoveAnimTime}ms ease`;

        centerCardClone.style.top = centerCardCloneTarget.top;
        centerCardClone.style.left = centerCardCloneTarget.left;
        handCardClone.style.top = handCardCloneTarget.top;
        handCardClone.style.left = handCardCloneTarget.left;

        if(newStateInHand == 'anchor'){
            centerCardClone.style.boxShadow = 'none';
            centerCardClone.style.transform = 'rotate(180deg)';
        }

        await this.game.bga.gameui.wait(cardMoveAnimTime);

        handCardClone.classList.remove('cloned-card');
        handCardClone.style.margin = null;
        handCardClone.style.top = null;
        handCardClone.style.left = null;
        handCardClone.style.transition = null;

        cardsContainer.querySelectorAll('.a-card.last-taken-card').forEach((card) => { card.classList.remove('last-taken-card'); });

        centerCardClone.classList.remove('cloned-card');
        centerCardClone.style.margin = null;
        centerCardClone.style.top = null;
        centerCardClone.style.left = null;
        centerCardClone.style.transition = null;
        centerCardClone.style.boxShadow = null;
        centerCardClone.style.transform = null;
        centerCardClone.style.zIndex = handCard.style.zIndex; //resting reef stacking order (location_in_hand), only meaningful once it's back in the reef
        centerCardClone.classList.add('last-taken-card'); //this class is needed in HandHandler.updateMobileCardSpacing
        centerCardClone.setAttribute('data-state-in-hand', newStateInHand);
        centerCardClone.setAttribute('data-location-in-hand', cardInHand.location_in_hand.toString());

        //replaceWith moves each clone out of the animation layer into its final row, in the same task as the style
        //cleanup above, so no frame is ever painted with a half-cleaned card in either place
        centerCard.replaceWith(handCardClone);
        handCard.replaceWith(centerCardClone);
        liftedCards.forEach(({ card, restingZIndex }) => card.style.zIndex = restingZIndex); //the layer is empty now, so this changes nothing visible

        this.game.centerHandler.refreshIcon(handCardClone.parentElement as HTMLDivElement); //the swapped-in card has landed; show its icon if it needs one
    }

    public updateMobileCardSpacing(){
        if(!this.game.isMobile())
            return;

        if(!this.mobileSpacingApplied){ //page load, nothing to animate from
            this.applyMobileCardSpacing();
            this.mobileSpacingApplied = true;
            return;
        }

        const lastTakenCard: HTMLDivElement = this.cardsContainer.querySelector('.last-taken-card');
        if(!lastTakenCard)
            return;

        //the card that was just swapped in occupied this hand slot as a facedown card a moment ago; simulate that to
        //capture what the layout looked like right before this change, so the margin change below can be animated (FLIP)
        const lastTaken_stateInHand: string = lastTakenCard.getAttribute('data-state-in-hand');
        lastTakenCard.setAttribute('data-state-in-hand', 'facedown');

        const cards: HTMLDivElement[] = Array.from(this.cardsContainer.querySelectorAll('.a-card:not(.cloned-card)'));
        this.applyMobileCardSpacing();
        const initialMargins = cards.map(card => {
            const computed = getComputedStyle(card);
            return { left: parseFloat(computed.marginLeft), right: parseFloat(computed.marginRight) };
        });

        lastTakenCard.setAttribute('data-state-in-hand', lastTaken_stateInHand);
        this.applyMobileCardSpacing();
        const afterMargins = cards.map(card => {
            const computed = getComputedStyle(card);
            return { left: parseFloat(computed.marginLeft), right: parseFloat(computed.marginRight) };
        });

        for(let i = 0; i < cards.length; i++){
            cards[i].style.marginLeft = initialMargins[i].left.toString() + 'px';
            cards[i].style.marginRight = initialMargins[i].right.toString() + 'px';
        };

        const slidingTime = 300;
        for(let i = 0; i < cards.length; i++){
            setTimeout(() => {
                cards[i].style.transition = `margin ${slidingTime}ms ease`;
                cards[i].style.marginLeft = afterMargins[i].left.toString() + 'px';
                cards[i].style.marginRight = afterMargins[i].right.toString() + 'px';
            }, 10);
        };

        //once the slide finishes, swap the px snapshot back out for freshly computed %-based margins (there's no CSS
        //fallback to hand off to anymore, and % keeps the spacing correct if the container gets resized later)
        setTimeout(() => {
            cards.forEach(card => card.style.transition = null);
            this.applyMobileCardSpacing();
        }, 10 + slidingTime);
    }

    //computes margin-left/margin-right for every card so the row spans MOBILE_HAND_SPAN_PERCENT of the container width,
    //split so facedown cards absorb most of the overlap and faceup cards stay more visible (FACEDOWN_TO_FACEUP_OVERLAP_RATIO).
    //margin-left is always 0% and the last card's margin-right is always 0%, so the visible span runs exactly from the
    //first card's left edge to the last card's right edge and stays centered no matter which card is first or last
    private applyMobileCardSpacing(){
        const cards: HTMLDivElement[] = Array.from(this.cardsContainer.querySelectorAll('.a-card:not(.cloned-card)'));
        if(cards.length === 0)
            return;

        const containerWidth = this.cardsContainer.getBoundingClientRect().width;

        cards[0].style.transition = 'none'; //temporarily disable any transform in case it's tilted if player has passed
        cards[0].style.transform = 'unset';

        const cardWidthPercent = (cards[0].getBoundingClientRect().width / containerWidth) * 100;
        cards[0].style.transform = null;
        cards[0].style.transition = null;

        const isFacedown = (card: HTMLDivElement) => card.getAttribute('data-state-in-hand') === 'facedown';

        const gapCards = cards.slice(0, -1); //every card but the last pulls its next sibling closer via margin-right
        const facedownGapCount = gapCards.filter(isFacedown).length;
        const faceupGapCount = gapCards.length - facedownGapCount;

        const requiredOverlapPercent = HandHandler.MOBILE_HAND_SPAN_PERCENT - cards.length * cardWidthPercent;
        const spreadDenominator = HandHandler.FACEDOWN_TO_FACEUP_OVERLAP_RATIO * facedownGapCount + faceupGapCount;
        let faceupMarginPercent = spreadDenominator !== 0 ? requiredOverlapPercent / spreadDenominator : 0;
        let facedownMarginPercent = faceupMarginPercent * HandHandler.FACEDOWN_TO_FACEUP_OVERLAP_RATIO;

        //never let a facedown card's own overlap cover it entirely (it needs to stay tappable); whatever squeeze it can no
        //longer absorb gets pushed onto the faceup cards instead, so the row still lands on the same total target width
        const minFacedownMarginPercent = -(cardWidthPercent - HandHandler.MIN_CLICKABLE_CARD_PERCENT);
        if(facedownMarginPercent < minFacedownMarginPercent){
            const shortfallTotal = facedownGapCount * (minFacedownMarginPercent - facedownMarginPercent);
            facedownMarginPercent = minFacedownMarginPercent;
            if(faceupGapCount > 0)
                faceupMarginPercent -= shortfallTotal / faceupGapCount;
        }

        cards.forEach((card, i) => {
            card.style.marginLeft = '0%';
            card.style.marginRight = (i === cards.length - 1) ? '0%' : `${(isFacedown(card) ? facedownMarginPercent : faceupMarginPercent).toFixed(3)}%`;
        });

        //judged on the margins just computed rather than on rendered positions, so a slide in progress (updateMobileCardSpacing) can't skew it.
        //the shift only moves cards vertically, so it never changes this result, and the class can't flip back and forth on its own
        const marginRightPercents = cards.map((card, i) => (i === cards.length - 1) ? 0 : (isFacedown(card) ? facedownMarginPercent : faceupMarginPercent));
        this.isContracted = this.hasBarelyVisibleCard(cardWidthPercent, marginRightPercents);
        this.refreshContractedShift();
    }

    //each card is covered from the left edge of the leftmost card after it, since later cards sit on top (z-index = location_in_hand)
    private hasBarelyVisibleCard(cardWidthPercent: number, marginRightPercents: number[]): boolean{
        const lefts = [0];
        for(let i = 0; i < marginRightPercents.length - 1; i++)
            lefts.push(lefts[i] + cardWidthPercent + marginRightPercents[i]);

        const minVisiblePercent = cardWidthPercent * HandHandler.CONTRACTED_VISIBLE_CARD_PERCENT / 100;
        let coveredFrom = Infinity;
        for(let i = lefts.length - 1; i >= 0; i--){
            const visiblePercent = Math.min(Math.max(coveredFrom - lefts[i], 0), cardWidthPercent);
            if(visiblePercent < minVisiblePercent)
                return true;
            coveredFrom = Math.min(coveredFrom, lefts[i]);
        }
        return false;
    }

    //only my own reef has tap targets, so other reefs keep their layout; desktop never shifts. every path that could
    //apply the shift (spacing, resize, layout switch, setMyHand) comes through here, so the gameEnded check keeps it off for good
    private refreshContractedShift(): void{
        this.cardsContainer.classList.toggle('reef-contracted', this.isMyHand && !this.gameEnded && this.game.isMobile() && this.isContracted);
    }

    //nothing in the reef is clickable once this player's game is over, so the extra room for tapping goes away
    public setGameEnded(gameEnded: boolean): void{
        this.gameEnded = gameEnded;
        this.refreshContractedShift();
    }

    public setMyHand(isMyHand: boolean): void{
        this.isMyHand = isMyHand;
        this.handContainer.setAttribute('data-is-myself', isMyHand ? 'true' : 'false');
        this.refreshContractedShift(); //spacing was first computed before the hand knew it was mine
    }
    public getHandContainer(): HTMLDivElement{ return this.handContainer;}
    public getScorePill(): HTMLSpanElement{ return this.handContainer.querySelector('.reef-score-pill') as HTMLSpanElement; } //filled by PlayerHandler.refreshScorePill
}