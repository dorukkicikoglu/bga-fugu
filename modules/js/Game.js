const GAP_TO_TARGET = 10;
const VIEWPORT_MARGIN = 8;
const ARROW_HALF_WIDTH = 8;
const BOX_BORDER_RADIUS = 10;
class ModalBoxHandler {
    constructor(game, targetElement, contentHTML, shouldNudge = false, emphasized = false, destroyAfter = false, loadingBarDuration = null, onExpire) {
        this.game = game;
        this.targetElement = targetElement;
        this.destroyAfter = destroyAfter;
        this.loadingBarTimeout = null;
        this.boxElement = document.createElement('div');
        this.boxElement.className = 'a-modal-box';
        this.boxElement.classList.toggle('modal-box-emphasized', emphasized);
        this.boxElement.innerHTML = `
            <div class="a-modal-box-arrow"></div>
            <div class="a-modal-box-inner">
                ${loadingBarDuration !== null && loadingBarDuration >= 0 ? '<div class="a-modal-box-loading-bar"></div>' : ''}
                <div class="a-modal-box-content">${contentHTML}</div>
            </div>
        `;
        this.arrowElement = this.boxElement.querySelector('.a-modal-box-arrow');
        this.loadingBarElement = this.boxElement.querySelector('.a-modal-box-loading-bar');
        document.body.appendChild(this.boxElement);
        this.reposition();
        this.resizeListener = () => this.reposition();
        window.addEventListener('resize', this.resizeListener);
        if (shouldNudge)
            this.nudge();
        setTimeout(() => {
            this.startLoadingBar(loadingBarDuration, onExpire);
        }, shouldNudge ? 80 : 0);
    }
    startLoadingBar(durationMs, onExpire) {
        if (!this.loadingBarElement || durationMs === null)
            return;
        this.loadingBarElement.style.transitionDuration = `${durationMs}ms`;
        requestAnimationFrame(() => requestAnimationFrame(() => {
            if (this.loadingBarElement)
                this.loadingBarElement.style.transform = 'scaleX(1)';
        }));
        this.loadingBarTimeout = setTimeout(() => {
            this.loadingBarTimeout = null;
            onExpire?.();
            if (this.destroyAfter)
                this.destroy();
        }, durationMs);
    }
    getElement() { return this.boxElement; }
    nudge() {
        this.boxElement.classList.remove('modal-box-nudge');
        void this.boxElement.offsetWidth; // restart the animation if it's already running
        this.boxElement.classList.add('modal-box-nudge');
        this.boxElement.addEventListener('animationend', () => {
            this.boxElement.classList.remove('modal-box-nudge');
        }, { once: true });
    }
    reposition() {
        const targetRect = this.targetElement.getBoundingClientRect();
        const boxRect = this.boxElement.getBoundingClientRect();
        const placeAbove = (targetRect.top - boxRect.height - GAP_TO_TARGET) >= VIEWPORT_MARGIN;
        const top = placeAbove
            ? targetRect.top - boxRect.height - GAP_TO_TARGET
            : targetRect.bottom + GAP_TO_TARGET;
        const targetCenterX = targetRect.left + targetRect.width / 2;
        const left = Math.max(VIEWPORT_MARGIN, Math.min(targetCenterX - boxRect.width / 2, window.innerWidth - boxRect.width - VIEWPORT_MARGIN));
        this.boxElement.style.top = `${top + window.scrollY}px`;
        this.boxElement.style.left = `${left + window.scrollX}px`;
        this.boxElement.classList.toggle('modal-box-above', placeAbove);
        this.boxElement.classList.toggle('modal-box-below', !placeAbove);
        const arrowLeft = Math.max(ARROW_HALF_WIDTH, Math.min(targetCenterX - left, boxRect.width - ARROW_HALF_WIDTH));
        this.arrowElement.style.left = `${arrowLeft}px`;
        const nearLeftCorner = (arrowLeft - ARROW_HALF_WIDTH) < BOX_BORDER_RADIUS;
        const nearRightCorner = (arrowLeft + ARROW_HALF_WIDTH) > (boxRect.width - BOX_BORDER_RADIUS);
        this.boxElement.classList.toggle('modal-box-flatten-top-left', !placeAbove && nearLeftCorner);
        this.boxElement.classList.toggle('modal-box-flatten-top-right', !placeAbove && nearRightCorner);
        this.boxElement.classList.toggle('modal-box-flatten-bottom-left', placeAbove && nearLeftCorner);
        this.boxElement.classList.toggle('modal-box-flatten-bottom-right', placeAbove && nearRightCorner);
    }
    destroy() {
        window.removeEventListener('resize', this.resizeListener);
        if (this.loadingBarTimeout)
            clearTimeout(this.loadingBarTimeout);
        const fadeOutTime = 300;
        this.boxElement.style.transition = `opacity ${fadeOutTime}ms ease`;
        this.boxElement.style.opacity = '0';
        setTimeout(() => { this.boxElement.remove(); }, fadeOutTime);
    }
}

/**
 * We create one State class per declared state on the PHP side, to handle all state specific code here.
 * onEnteringState, onLeavingState and onPlayerActivationChange are predefined names that will be called by the framework.
 * When executing code in this state, you can access the args using this.args
 */
class PlayerTurn {
    constructor(game, bga) {
        this.game = game;
        this.bga = bga;
        this.badHalfWarningBox = null;
        this.maxIndicatorTooltipAdded = false;
        this.swapScores = {}; //my score after each possible swap, from the server (active player only)
    }
    /**
     * This method is called each time we are entering the game state. You can use this method to perform some user interface changes at this moment.
     */
    onEnteringState(args, isCurrentPlayerActive) {
        this.game.centerHandler.updatePlaceability(args.centerCardsPlaceability);
        this.swapScores = args?._private?.swapScores ?? {};
        if (isCurrentPlayerActive) {
            //reserve a slot for the pass button inside the title itself; setTitle's args are substituted as raw HTML
            //(same mechanism used for ${you}/${actplayer}), so an empty span placeholder can be targeted right after
            this.bga.statusBar.setTitle(this.game.isDesktop() ? _('${you} must swap 2 cards or ${passButton}') : _('${you} must swap or ${passButton}'), { passButton: '<span id="pass-button-slot"></span>' });
            this.swapButton = this.bga.statusBar.addActionButton(_(''), () => this.swapClicked(), { id: 'swap-button' });
            this.swapButton.style.display = 'none';
            //addActionButton still builds the button through the framework (so markup/behavior stays identical to a
            //normal status bar button); `destination` just relocates it into the title's placeholder span instead
            this.bga.statusBar.addActionButton(_('Pass'), () => this.passClicked(), {
                id: 'pass-button',
                color: 'alert',
                destination: document.getElementById('pass-button-slot'),
            });
            this.addMaxIndicator();
        }
        else {
            this.bga.statusBar.setTitle(_('${actplayer} must play a card or pass'));
        }
    }
    /**
     * This method is called each time we are leaving the game state. You can use this method to perform some user interface changes at this moment.
     */
    onLeavingState(args, isCurrentPlayerActive) {
        document.querySelectorAll('.a-card.selected-center-card').forEach(card => card.classList.remove('selected-center-card'));
        document.querySelectorAll('.a-card.selected-hand-card').forEach(card => card.classList.remove('selected-hand-card'));
        this.game.centerHandler.clearSwapPreviewHighlights();
        this.game.swapLineHandler.hide();
        this.clearBadHalfWarning();
        this.removeMaxIndicator();
        this.swapScores = {};
        this.game.clearScorePreview(this.game.getMyPlayerID());
    }
    /**
     * This method is called each time the current player becomes active or inactive in a MULTIPLE_ACTIVE_PLAYER state. You can use this method to perform some user interface changes at this moment.
     * on MULTIPLE_ACTIVE_PLAYER states, you may want to call this function in onEnteringState using `this.onPlayerActivationChange(args, isCurrentPlayerActive)` at the end of onEnteringState.
     * If your state is not a MULTIPLE_ACTIVE_PLAYER one, you can delete this function.
     */
    onPlayerActivationChange(args, isCurrentPlayerActive) {
    }
    passClicked() {
        this.game.swapLineHandler.hide();
        this.game.clearScorePreview(this.game.getMyPlayerID()); //passing changes nothing, so the swap's preview would mislead
        const confirmationPromise = this.bga.dialogs.confirmation(_("Pass and END YOUR GAME?"));
        const confirmButton = document.getElementById('confirmation-button-yes');
        if (confirmButton) {
            confirmButton.textContent = _('Yes, end my game');
            confirmButton.classList.remove('bgabutton_blue');
            confirmButton.classList.add('bgabutton_red');
        }
        confirmationPromise.then(result => {
            if (result) {
                this.restoreSwapLineIfActionFails(this.bga.actions.performAction("actPass"));
            }
            else {
                this.game.swapLineHandler.refresh(); //pass was cancelled, so the cards are still selected
                this.game.centerHandler.refreshScorePreview();
            }
        });
    }
    swapClicked() {
        if (!this.game.myself)
            return;
        this.clearBadHalfWarning();
        const centerCardDiv = this.game.centerHandler.getCenterContainer().querySelector('.selected-center-card');
        const handCardDiv = this.game.myself.getHand().getHandContainer().querySelector('.selected-hand-card');
        if (!centerCardDiv || !handCardDiv)
            return;
        const centerCardID = centerCardDiv.getAttribute('data-card-id');
        const handCardLocation = parseInt(handCardDiv.getAttribute('data-location-in-hand'));
        this.game.swapLineHandler.hide();
        this.restoreSwapLineIfActionFails(this.bga.actions.performAction("actSwapCards", {
            centerCardID: centerCardID,
            handCardLocation: handCardLocation
        }));
    }
    //performAction gives undefined if checkAction prevented the call, and rejects if the server refused it. either way
    //the cards are still selected, so the line that was hidden on click has to come back
    //the score preview stays as it is (nothing touches it on click either): the same cards are still selected
    restoreSwapLineIfActionFails(actionRequest) {
        if (!actionRequest) {
            this.game.swapLineHandler.refresh();
            return;
        }
        actionRequest.catch(() => this.game.swapLineHandler.refresh());
    }
    updateBadHalfWarning(cardRank, handCardLocation, lastClickedCardDiv) {
        this.clearBadHalfWarning();
        if (!this.isPlayingFirstTurnOnBadHalf(cardRank, handCardLocation)) {
            this.swapButton.disabled = false;
            return;
        }
        const warningHTML = _("Starting with {$centerCardRank} there looks hard, since the highest card is {$highestCardInDeck}")
            .replace('{$centerCardRank}', `<b>${cardRank.toString()}</b>`)
            .replace('{$highestCardInDeck}', `<b>${this.game.getDeckLength().toString()}</b>`);
        this.swapButton.disabled = true;
        this.badHalfWarningBox = new ModalBoxHandler(this.game, lastClickedCardDiv, warningHTML, true, false, false, PlayerTurn.BAD_HALF_LOADING_BAR_MS, () => {
            this.swapButton.disabled = false;
        });
    }
    clearBadHalfWarning() {
        if (this.badHalfWarningBox) {
            this.badHalfWarningBox.destroy();
            this.badHalfWarningBox = null;
        }
    }
    isPlayingFirstTurnOnBadHalf(cardRank, handLocation) {
        const handContainer = this.game.myself.getHand().getHandContainer();
        const isFirstTurn = handContainer.querySelectorAll('.a-card:not([data-state-in-hand="facedown"])').length === 0;
        if (!isFirstTurn)
            return false;
        const cardsInHand = handContainer.querySelectorAll('.a-card');
        const numberOfCardsInHand = cardsInHand.length;
        const deckLength = this.bga.gameui.gamedatas.deckLength;
        if (cardRank < handLocation) //each card lower than this card would have a space on the left
            return true;
        if (deckLength - cardRank < numberOfCardsInHand - handLocation) //each card lower than this card would have a space on the left
            return true;
        const shouldBePlacedAt = Math.ceil((cardRank / deckLength) * numberOfCardsInHand);
        const offset = Math.abs(shouldBePlacedAt - handLocation);
        const rankDistanceToEdge = Math.min(shouldBePlacedAt - 1, numberOfCardsInHand - shouldBePlacedAt);
        const maxDistance = (rankDistanceToEdge <= 3) ? 2 : 3;
        return offset > maxDistance;
    }
    //"max: [highest card] (i)" hint at the end of the status bar actions. the highest card is the deck length, which
    //only depends on player count, so the card icon carries no suit (card art is picked by data-rank alone)
    addMaxIndicator() {
        this.removeMaxIndicator(); //no duplicates if the state is re-entered before the status bar gets cleared
        const generalActions = document.getElementById('generalactions');
        if (!generalActions)
            return;
        const deckLength = this.game.getDeckLength();
        generalActions.insertAdjacentHTML('beforeend', `
            <span id="${PlayerTurn.MAX_INDICATOR_ID}" class="status-max">
                <span class="status-max-label">${_('max:')}</span>
                <div class="minimised-card-icon"><div class="a-card" id="status-max-card" data-rank="${deckLength}"></div></div>
                <i class="status-max-info fa6 fa-circle-info"></i>
            </span>
        `);
        const playerCount = Object.keys(this.bga.gameui.gamedatas.players).length;
        const tooltipText = (this.game.isSoloMode() ? _('Cards in a solo game are numbered from 1 to ${max}') : _('Cards in a ${playerCount}-player game are numbered from 1 to ${max}'))
            .replace('${playerCount}', playerCount.toString())
            .replace('${max}', deckLength.toString());
        //.tooltip-wrapper gives it the same gradient background (and arrow) as the cards' tooltip
        this.game.tooltipHandler.addTooltipHtml(PlayerTurn.MAX_INDICATOR_ID, `<div class="tooltip-wrapper"><div class="status-max-tooltip-text">${tooltipText}</div></div>`);
        this.maxIndicatorTooltipAdded = true;
    }
    removeMaxIndicator() {
        if (this.maxIndicatorTooltipAdded) { //tracked separately: the framework may already have emptied #generalactions
            this.game.tooltipHandler.removeTooltip(PlayerTurn.MAX_INDICATOR_ID);
            this.maxIndicatorTooltipAdded = false;
        }
        document.getElementById(PlayerTurn.MAX_INDICATOR_ID)?.remove();
    }
    //the swap button only toggles an inline display style, so CSS can't tell it's showing; mirror it as a class
    //(hiding itself is mobile-only, see .status-max.swap-button-visible in Game.scss)
    setMaxIndicatorSwapButtonVisible(visible) {
        document.getElementById(PlayerTurn.MAX_INDICATOR_ID)?.classList.toggle('swap-button-visible', visible);
    }
    getSwapButton() { return this.swapButton; }
    ;
    getSwapScore(centerCardID, handCardLocation) { return this.swapScores[centerCardID]?.[handCardLocation] ?? null; } //null: not my turn, or no such swap
}
PlayerTurn.BAD_HALF_LOADING_BAR_MS = 5000;
PlayerTurn.MAX_INDICATOR_ID = 'status-max';

class HandHandler {
    constructor(game, owner, handData) {
        this.game = game;
        this.owner = owner;
        this.handData = handData;
        this.isMyHand = false;
        this.mobileSpacingApplied = false;
        this.resizeDebounceTimeout = null;
        this.isContracted = false;
        this.gameEnded = false;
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
            this.fillAvatar(this.handContainer.querySelector('.reef-player-avatar'));
            const playerButton = this.handContainer.querySelector('.reef-player');
            playerButton.addEventListener('click', () => this.game.prefHandler?.togglePlayersDisplay());
            playerButton.addEventListener('keydown', (event) => {
                if (event.key !== 'Enter' && event.key !== ' ')
                    return;
                event.preventDefault(); //no page scroll on Space
                this.game.prefHandler?.togglePlayersDisplay();
            });
            parent.appendChild(this.handContainer);
        }
        this.cardsContainer = (this.handContainer && this.handContainer.querySelector('.cards-container'));
        this.cardsContainer.style.setProperty('--reef-contracted-shift', (HandHandler.CONTRACTED_SHIFT_CARD_PERCENT / 100).toString());
        this.cardsContainer.addEventListener('click', (event) => { this.cardsContainerClicked(event); });
        this.displayHand();
    }
    //called by Game.onScreenWidthChange (BGA's resize hook, covers orientation changes too) since screen dimensions
    //can change without this hand's contents changing, so spacing needs recomputing on its own trigger too
    recomputeMobileCardSpacing() {
        if (!this.game.isMobile()) {
            for (let card of Array.from(this.cardsContainer.querySelectorAll('.a-card'))) {
                card.style.marginLeft = null;
                card.style.marginRight = null;
            }
            this.refreshContractedShift();
            return;
        }
        if (this.resizeDebounceTimeout)
            clearTimeout(this.resizeDebounceTimeout);
        this.resizeDebounceTimeout = setTimeout(() => this.applyMobileCardSpacing(), 100);
    }
    displayHand() {
        this.cardsContainer.innerHTML = ''; // Clear existing cards
        for (let cardData of this.handData)
            this.insertCardToHand(cardData);
        this.updateMobileCardSpacing();
    }
    insertCardToHand(cardData) {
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
    fillAvatar(avatarContainer) {
        const boardAvatar = document.getElementById('avatar_' + this.owner.getPlayerID());
        const boardSource = boardAvatar instanceof HTMLImageElement ? boardAvatar.getAttribute('src') : null;
        const sources = [
            this.getOfficialAvatarUrl(),
            boardSource ? boardSource.replace(/_(32|50|92)(\.\w+)(?=$|\?)/, '_' + HandHandler.AVATAR_SIZE + '$2') : null,
            boardSource,
        ].filter((source, index, all) => source && all.indexOf(source) === index);
        if (sources.length === 0) {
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
            if (sourceIndex < sources.length)
                image.setAttribute('src', sources[sourceIndex]);
            else {
                image.remove();
                this.showAvatarInitial(avatarContainer);
            }
        });
        image.setAttribute('src', sources[0]);
        avatarContainer.appendChild(image);
    }
    getOfficialAvatarUrl() {
        const bgaPlayers = this.game.bga.players;
        if (!bgaPlayers || typeof bgaPlayers.getPlayerAvatarUrl !== 'function')
            return null;
        try {
            return bgaPlayers.getPlayerAvatarUrl(this.owner.getPlayerID(), HandHandler.AVATAR_SIZE) || null;
        }
        catch (e) {
            console.warn('bga.players.getPlayerAvatarUrl failed, using the player board avatar', e);
            return null;
        }
    }
    showAvatarInitial(avatarContainer) {
        avatarContainer.classList.add('reef-player-avatar-initial');
        avatarContainer.textContent = Array.from(this.owner.getPlayerName())[0]?.toUpperCase() ?? '';
    }
    static isLightColor(hexColor) {
        const channels = [0, 2, 4].map(offset => parseInt(hexColor.substring(offset, offset + 2), 16) / 255);
        const [red, green, blue] = channels.map(channel => channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4));
        return 0.2126 * red + 0.7152 * green + 0.0722 * blue > HandHandler.LIGHT_COLOR_LUMINANCE;
    }
    setHandTitle(title) {
        const titleElement = this.handContainer.querySelector('.my-hand-title-text');
        if (titleElement)
            titleElement.textContent = title;
    }
    cardsContainerClicked(event) {
        if (!this.isMyHand)
            return;
        if (!this.game.bga.players.isCurrentPlayerActive())
            return;
        if (!['PlayerTurn'].includes(this.game.getGameStateName()))
            return;
        if (this.game.bga.gameui.isInterfaceLocked())
            return;
        if (!event.target.classList.contains('a-card'))
            return;
        if (event.target.getAttribute('data-state-in-hand') !== 'facedown')
            return;
        this.handCardClicked(event.target);
    }
    handCardClicked(cardDiv) {
        const selectedCardClass = 'selected-hand-card';
        const cardWasAlreadySelected = cardDiv.classList.contains(selectedCardClass);
        this.cardsContainer.querySelectorAll('div.a-card').forEach((card) => card.classList.remove(selectedCardClass));
        if (cardWasAlreadySelected) {
            this.game.centerHandler.cardsUnselected();
            return;
        }
        cardDiv.classList.add(selectedCardClass);
        this.game.centerHandler.checkBothCardsSelected(cardDiv);
    }
    async animateCardSwap(handCardLocation, cardInCenter, cardInHand, newStateInHand) {
        const centerContainer = this.game.centerHandler.getCenterContainer();
        const cardsContainer = this.getHandContainer().querySelector('.cards-container');
        centerContainer.querySelectorAll('.a-card.selected-center-card').forEach(element => element.classList.remove('selected-center-card'));
        cardsContainer.querySelectorAll('.a-card.selected-hand-card').forEach(element => element.classList.remove('selected-hand-card'));
        const centerCard = centerContainer.querySelector(`[data-card-id="${cardInCenter.card_id}"]`);
        const handCard = cardsContainer.querySelector(`[data-location-in-hand="${handCardLocation}"]`);
        const handCardClone = this.game.createCardDiv(cardInHand);
        handCardClone.classList.add('cloned-card');
        if (!centerCard || !handCard || !handCardClone)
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
        const liftedCards = Array.from(cardsContainer.querySelectorAll('.a-card:not(.cloned-card)'))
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
        if (newStateInHand == 'anchor') {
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
        this.game.centerHandler.refreshIcon(handCardClone.parentElement); //the swapped-in card has landed; show its icon if it needs one
    }
    updateMobileCardSpacing() {
        if (!this.game.isMobile())
            return;
        if (!this.mobileSpacingApplied) { //page load, nothing to animate from
            this.applyMobileCardSpacing();
            this.mobileSpacingApplied = true;
            return;
        }
        const lastTakenCard = this.cardsContainer.querySelector('.last-taken-card');
        if (!lastTakenCard)
            return;
        //the card that was just swapped in occupied this hand slot as a facedown card a moment ago; simulate that to
        //capture what the layout looked like right before this change, so the margin change below can be animated (FLIP)
        const lastTaken_stateInHand = lastTakenCard.getAttribute('data-state-in-hand');
        lastTakenCard.setAttribute('data-state-in-hand', 'facedown');
        const cards = Array.from(this.cardsContainer.querySelectorAll('.a-card:not(.cloned-card)'));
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
        for (let i = 0; i < cards.length; i++) {
            cards[i].style.marginLeft = initialMargins[i].left.toString() + 'px';
            cards[i].style.marginRight = initialMargins[i].right.toString() + 'px';
        }
        ;
        const slidingTime = 300;
        for (let i = 0; i < cards.length; i++) {
            setTimeout(() => {
                cards[i].style.transition = `margin ${slidingTime}ms ease`;
                cards[i].style.marginLeft = afterMargins[i].left.toString() + 'px';
                cards[i].style.marginRight = afterMargins[i].right.toString() + 'px';
            }, 10);
        }
        ;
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
    applyMobileCardSpacing() {
        const cards = Array.from(this.cardsContainer.querySelectorAll('.a-card:not(.cloned-card)'));
        if (cards.length === 0)
            return;
        const containerWidth = this.cardsContainer.getBoundingClientRect().width;
        cards[0].style.transition = 'none'; //temporarily disable any transform in case it's tilted if player has passed
        cards[0].style.transform = 'unset';
        const cardWidthPercent = (cards[0].getBoundingClientRect().width / containerWidth) * 100;
        cards[0].style.transform = null;
        cards[0].style.transition = null;
        const isFacedown = (card) => card.getAttribute('data-state-in-hand') === 'facedown';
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
        if (facedownMarginPercent < minFacedownMarginPercent) {
            const shortfallTotal = facedownGapCount * (minFacedownMarginPercent - facedownMarginPercent);
            facedownMarginPercent = minFacedownMarginPercent;
            if (faceupGapCount > 0)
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
    hasBarelyVisibleCard(cardWidthPercent, marginRightPercents) {
        const lefts = [0];
        for (let i = 0; i < marginRightPercents.length - 1; i++)
            lefts.push(lefts[i] + cardWidthPercent + marginRightPercents[i]);
        const minVisiblePercent = cardWidthPercent * HandHandler.CONTRACTED_VISIBLE_CARD_PERCENT / 100;
        let coveredFrom = Infinity;
        for (let i = lefts.length - 1; i >= 0; i--) {
            const visiblePercent = Math.min(Math.max(coveredFrom - lefts[i], 0), cardWidthPercent);
            if (visiblePercent < minVisiblePercent)
                return true;
            coveredFrom = Math.min(coveredFrom, lefts[i]);
        }
        return false;
    }
    //only my own reef has tap targets, so other reefs keep their layout; desktop never shifts. every path that could
    //apply the shift (spacing, resize, layout switch, setMyHand) comes through here, so the gameEnded check keeps it off for good
    refreshContractedShift() {
        this.cardsContainer.classList.toggle('reef-contracted', this.isMyHand && !this.gameEnded && this.game.isMobile() && this.isContracted);
    }
    //nothing in the reef is clickable once this player's game is over, so the extra room for tapping goes away
    setGameEnded(gameEnded) {
        this.gameEnded = gameEnded;
        this.refreshContractedShift();
    }
    setMyHand(isMyHand) {
        this.isMyHand = isMyHand;
        this.handContainer.setAttribute('data-is-myself', isMyHand ? 'true' : 'false');
        this.refreshContractedShift(); //spacing was first computed before the hand knew it was mine
    }
    getHandContainer() { return this.handContainer; }
    getScorePill() { return this.handContainer.querySelector('.reef-score-pill'); } //filled by PlayerHandler.refreshScorePill
}
HandHandler.MOBILE_HAND_SPAN_PERCENT = 99; //cards should span 98%-100% of the container's width
HandHandler.FACEDOWN_TO_FACEUP_OVERLAP_RATIO = 1.8; //facedown cards can overlap more since they don't need to stay readable
HandHandler.MIN_CLICKABLE_CARD_PERCENT = 1; //facedown cards are clickable, so at least this much of one must stay uncovered
HandHandler.CONTRACTED_VISIBLE_CARD_PERCENT = 10; //my reef counts as too contracted once any card shows less than this much of its own width
HandHandler.CONTRACTED_SHIFT_CARD_PERCENT = 10; //...and then its facedown cards move this much of the card height further from the other row, see .reef-contracted in Game.scss
HandHandler.AVATAR_SIZE = 184; //BGA serves avatars at 32, 50, 92 and 184 px: the board's 32 would blur in the Reef title circle
HandHandler.LIGHT_COLOR_LUMINANCE = 0.3; //relative luminance above which white text on the color falls under a 3:1 contrast: the avatar initial gets dark text instead
//the score pill's star and preview arrow are drawn, not typed: Roboto has neither ★ nor →, and each platform's fallback font
//sets them at its own size and height (low and small on Android). viewBoxes are tight to the shapes, so the CSS size is the
//ink size ($score-pill-star-height, $score-pill-arrow-width in Game.scss); currentColor follows the pill's text color
HandHandler.SCORE_STAR_SVG = '<svg viewBox="0 0 19.02 18.09" aria-hidden="true" focusable="false"><path d="M9.51 0.00 11.98 6.60 19.02 6.91 13.51 11.30 15.39 18.09 9.51 14.20 3.63 18.09 5.52 11.30 0.00 6.91 7.04 6.60Z" fill="currentColor"/></svg>';
HandHandler.SCORE_ARROW_SVG = '<svg viewBox="0 0 16 10" aria-hidden="true" focusable="false"><path d="M1 5H15M10.5 1L15 5L10.5 9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

class PlayerHandler {
    constructor(game, playerID, playerName, playerColor, playerNo, playerHandData, player_game_ended, scoringData) {
        this.game = game;
        this.playerID = playerID;
        this.playerName = playerName;
        this.playerColor = playerColor;
        this.playerNo = playerNo;
        this.playerHandData = playerHandData;
        this.player_game_ended = player_game_ended;
        this.scoringData = scoringData;
        this.scorePreview = null; //setScorePreview: shown on the score pill until cleared or a real score comes in
        this.scorePillAnimationID = 0; //bumped by every pill change, so the pending step of an interrupted animation does nothing
        this.scorePillTarget = null; //the content last asked for (setScorePillContent): the DOM lags behind it while a step is pending
        this.scorePillCollapse = null; //a collapse running (collapseScorePill)
        this.overallPlayerBoard = this.game.bga.playerPanels.getElement(this.playerID).closest('.player-board');
        const star = this.overallPlayerBoard.querySelector('.fa-star');
        if (star) {
            this.anchorTextDiv = document.createElement('div');
            this.anchorTextDiv.classList.add('anchor-text');
            this.anchorTextDiv.innerText = this.scoringData.anchorCount.toString();
            star.insertAdjacentElement('afterend', this.anchorTextDiv);
            this.anchorTextDiv.insertAdjacentHTML('afterend', '<i class="fa6 fa-anchor"></i>');
        }
        this.scoreCounter = new ebg.counter();
        this.scoreCounter.create(`player_score_${this.playerID}`, {
            value: this.scoringData['totalScore'],
            playerCounter: 'Points',
            playerId: this.playerID,
        });
        this.createCoralCounterContainer();
        this.displayCoralIcons();
        this.hand = new HandHandler(this.game, this, this.playerHandData);
        this.scorePill = this.hand.getScorePill();
        this.refreshScorePill();
        this.setGameEnded(this.player_game_ended, false);
    }
    setGameEnded(gameEnded, skipDarkening) {
        this.player_game_ended = gameEnded;
        this.hand.setGameEnded(gameEnded); //before the early return: everyone having ended skips the darkening, not this
        if (!gameEnded || skipDarkening)
            return;
        this.overallPlayerBoard.classList.add('game-ended-player-board');
        this.hand.getHandContainer().classList.add('game-ended-player-hand');
    }
    updateScoring(updatedScoring) {
        this.scoringData = updatedScoring;
        this.scoreCounter.toValue(this.scoringData.totalScore);
        this.scorePreview = null; //a real score replaces any preview
        this.refreshScorePill();
        if (this.anchorTextDiv)
            this.anchorTextDiv.innerText = this.scoringData.anchorCount.toString();
        this.displayCoralIcons();
    }
    //[BGA] the Reef's score pill shows scoringData.totalScore, the board counter's value, so there is one source of
    //truth. A preview only covers it: the real score and the previewed one, "-13 → -12", on a hollow pill (.score-preview in
    //Game.scss), until cleared or until updateScoring brings the real one
    setScorePreview(previewScore) {
        this.scorePreview = previewScore;
        this.refreshScorePill();
    }
    clearScorePreview() {
        if (this.scorePreview === null)
            return;
        this.scorePreview = null;
        this.refreshScorePill();
    }
    refreshScorePill() {
        this.setScorePillContent(String(this.scoringData.totalScore), this.scorePreview === null ? null : String(this.scorePreview));
    }
    //the score pill's only way to change content: "★23", or with a preview "★23 → 30" (previewText "30"). Anchored by its right
    //edge, the pill grows and shrinks to the left.
    //Expand (into a preview, or to a longer one): the width grows first (overflow hidden), then the preview part fades in, so it
    //never shows clipped. A longer preview first fades the shown one out.
    //Collapse (out of a preview): one step over the collapse duration (collapseScorePill).
    //A change during an animation starts from the pill's current width. A real score changing with no preview change, reduced
    //motion and BGA skipping animations (replays, fast-forward) get the final state at once
    setScorePillContent(valueText, previewText) {
        const target = valueText + '|' + (previewText ?? '');
        if (target === this.scorePillTarget)
            return; //asked again for the same content: leave a running animation alone
        this.scorePillTarget = target;
        const animationID = ++this.scorePillAnimationID;
        this.finishScorePillCollapse(true); //a collapse still running ends here, at the width it had reached
        const { previewPart, previewValueSpan } = this.getScorePillParts();
        const previewChanges = previewValueSpan.textContent !== (previewText ?? ''); //against what shows: back to it mid-fade-out, it just fades in again
        const animated = previewChanges && this.isScorePillAnimated();
        const partVisible = parseFloat(getComputedStyle(previewPart).opacity) > 0;
        //a collapse's colors (hollow to solid) take the collapse duration and curve, so they end with the width; set before
        //the class change below, since a transition takes the duration in force when it starts
        const collapsing = animated && previewText === null;
        if (collapsing)
            this.setScorePillColorTiming(this.getScorePillDurationMs('--score-pill-collapse-duration'));
        this.scorePill.classList.toggle('score-preview', previewText !== null); //the border and padding swap keeps the size
        if (!animated) {
            this.scorePill.style.transition = 'none'; //the colors too (the class change above): reduced motion and skipped animations get the final state at once
            this.writeScorePillContent(valueText, previewText);
            previewPart.classList.toggle(PlayerHandler.SCORE_PILL_PART_SHOWN_CLASS, previewText !== null);
            this.scorePill.style.width = '';
            this.setScorePillColorTiming(null);
            void this.scorePill.offsetWidth; //the final state, committed without a transition
            this.scorePill.style.transition = '';
            return;
        }
        if (collapsing && partVisible) {
            this.collapseScorePill(animationID, valueText);
            return;
        }
        const mustFadeOutFirst = partVisible && previewText !== null && this.measureScorePillWidth(valueText, previewText) > parseFloat(getComputedStyle(this.scorePill).width);
        if (!mustFadeOutFirst) {
            this.resizeScorePill(animationID, valueText, previewText); //also a collapse cut short mid-expand: the preview part isn't showing yet
            return;
        }
        previewPart.classList.remove(PlayerHandler.SCORE_PILL_PART_SHOWN_CLASS);
        setTimeout(() => {
            if (animationID === this.scorePillAnimationID)
                this.resizeScorePill(animationID, valueText, previewText);
        }, this.getScorePillDurationMs('--score-pill-fade-duration') + PlayerHandler.SCORE_PILL_SETTLE_MARGIN_MS);
    }
    //the width transition itself: the current width (mid-animation too) set explicitly, the new content measured at auto,
    //then the new width set, which the CSS transition animates: over the expand duration when growing, the shorter collapse
    //one when shrinking (--score-pill-width-duration, which the width transition reads). Back to auto once it has ended, then
    //the preview part fades in
    resizeScorePill(animationID, valueText, previewText) {
        const { previewPart } = this.getScorePillParts();
        const fromWidth = getComputedStyle(this.scorePill).width;
        this.writeScorePillContent(valueText, previewText);
        this.scorePill.style.width = ''; //auto cancels a running width transition (auto doesn't interpolate), so the read below is the new content's width
        const toWidth = getComputedStyle(this.scorePill).width;
        const durationProperty = parseFloat(toWidth) < parseFloat(fromWidth) ? '--score-pill-collapse-duration' : '--score-pill-resize-duration';
        const durationMs = this.getScorePillDurationMs(durationProperty);
        this.scorePill.style.setProperty('--score-pill-width-duration', durationMs + 'ms');
        this.scorePill.style.width = fromWidth;
        void this.scorePill.offsetWidth; //commit the start width (and duration), so the end width below transitions from it
        this.scorePill.style.width = toWidth;
        setTimeout(() => {
            if (animationID !== this.scorePillAnimationID)
                return;
            this.scorePill.style.width = '';
            this.setScorePillColorTiming(null);
            previewPart.classList.toggle(PlayerHandler.SCORE_PILL_PART_SHOWN_CLASS, previewText !== null);
        }, durationMs + PlayerHandler.SCORE_PILL_SETTLE_MARGIN_MS);
    }
    //out of a shown preview in one step: the colors (already started), and the spans that go narrowing to nothing and fading
    //out, all over the collapse duration with the same ease-out. The pill stays at auto width, so it follows its content frame
    //by frame and ends with it. What stays is the number the pill ends on, never clipped: a cancelled preview keeps the score
    //and loses "→ 30"; a confirmed swap's new score is the previewed number, so "30" stays where it is (the pill is anchored by
    //its right edge) and "23 →" goes. Each removed span clips only itself (overflow hidden), from its own right side.
    //The spacing is a flex gap, which stays beside an item even at 0 width, so each removed span also takes one gap back with
    //a negative margin: the one after it while something follows it, else the one before it
    collapseScorePill(animationID, valueText) {
        const { valueSpan, previewPart, arrowSpan, previewValueSpan } = this.getScorePillParts();
        const keepPreviewValue = valueText !== valueSpan.textContent && valueText === previewValueSpan.textContent;
        if (!keepPreviewValue)
            valueSpan.textContent = valueText; //normally unchanged (a cancelled preview); a new score that isn't the previewed one shows at once
        const removedSpans = keepPreviewValue ? [valueSpan, arrowSpan] : [previewPart];
        const durationMs = this.getScorePillDurationMs('--score-pill-collapse-duration');
        this.scorePill.style.width = ''; //auto: the pill follows its content
        const endMargins = removedSpans.map(span => {
            const style = getComputedStyle(span);
            Object.assign(span.style, { transition: 'none', overflow: 'hidden', minWidth: '0px', width: style.width, marginLeft: style.marginLeft, marginRight: style.marginRight });
            const gap = -(parseFloat(getComputedStyle(span.parentElement).columnGap) || 0) + 'px';
            return span.nextElementSibling ? { marginLeft: '0px', marginRight: gap } : { marginLeft: gap, marginRight: '0px' };
        });
        void this.scorePill.offsetWidth; //commit the start sizes, so the end sizes below transition from them
        removedSpans.forEach((span, i) => Object.assign(span.style, { transition: `width ${durationMs}ms ease-out, margin ${durationMs}ms ease-out, opacity ${durationMs}ms ease-out`, width: '0px', opacity: '0', ...endMargins[i] }));
        this.scorePillCollapse = {
            valueText,
            removedSpans,
            timer: setTimeout(() => {
                if (animationID === this.scorePillAnimationID)
                    this.finishScorePillCollapse(false);
            }, durationMs + PlayerHandler.SCORE_PILL_SETTLE_MARGIN_MS),
        };
    }
    //the collapse's end: the pill's usual content for the score (the same layout as the collapsed one, so nothing moves) and
    //no inline styles. Cut short by a new change (interrupted), the pill keeps the width it had reached, which the next step
    //starts from
    finishScorePillCollapse(interrupted) {
        if (!this.scorePillCollapse)
            return;
        const { valueText, removedSpans, timer } = this.scorePillCollapse;
        this.scorePillCollapse = null;
        clearTimeout(timer);
        const reachedWidth = getComputedStyle(this.scorePill).width;
        this.writeScorePillContent(valueText, null);
        for (const span of removedSpans)
            Object.assign(span.style, { transition: '', overflow: '', minWidth: '', width: '', marginLeft: '', marginRight: '', opacity: '' });
        const { previewPart } = this.getScorePillParts();
        previewPart.style.transition = 'none'; //hidden at once, so the next change doesn't take it for a preview still showing
        previewPart.classList.remove(PlayerHandler.SCORE_PILL_PART_SHOWN_CLASS);
        void previewPart.offsetWidth;
        previewPart.style.transition = '';
        this.setScorePillColorTiming(null);
        this.scorePill.style.width = interrupted ? reachedWidth : '';
    }
    //the colors' transition timing for a collapse (null: back to the stylesheet's, $score-pill-fade-duration)
    setScorePillColorTiming(durationMs) {
        if (durationMs === null) {
            this.scorePill.style.removeProperty('--score-pill-color-duration');
            this.scorePill.style.removeProperty('--score-pill-color-easing');
            return;
        }
        this.scorePill.style.setProperty('--score-pill-color-duration', durationMs + 'ms');
        this.scorePill.style.setProperty('--score-pill-color-easing', 'ease-out');
    }
    writeScorePillContent(valueText, previewText) {
        const { valueSpan, previewPart, previewValueSpan } = this.getScorePillParts();
        valueSpan.textContent = valueText;
        previewValueSpan.textContent = previewText ?? '';
        previewPart.classList.toggle(PlayerHandler.SCORE_PILL_PART_EMPTY_CLASS, previewText === null); //the arrow (an svg) stays in it for good
    }
    //the pill's width at auto for some content, on a hidden copy, so the pill itself (and a running transition) is untouched
    measureScorePillWidth(valueText, previewText) {
        const copy = this.scorePill.cloneNode(true);
        copy.removeAttribute('id');
        copy.style.cssText = 'width: auto; visibility: hidden; transition: none;';
        copy.querySelector('.reef-score-value').textContent = valueText;
        copy.querySelector('.reef-score-preview-value').textContent = previewText ?? '';
        copy.querySelector('.reef-score-preview-part').classList.toggle(PlayerHandler.SCORE_PILL_PART_EMPTY_CLASS, previewText === null);
        this.scorePill.parentElement.appendChild(copy);
        const width = parseFloat(getComputedStyle(copy).width);
        copy.remove();
        return width;
    }
    //the durations live in Game.scss ($score-pill-resize-duration, $score-pill-collapse-duration, $score-pill-fade-duration), handed to the pill as custom properties
    getScorePillDurationMs(propertyName) {
        const value = getComputedStyle(this.scorePill).getPropertyValue(propertyName).trim();
        return parseFloat(value) * (value.endsWith('ms') ? 1 : 1000) || 0;
    }
    getScorePillParts() {
        return {
            valueSpan: this.scorePill.querySelector('.reef-score-value'),
            previewPart: this.scorePill.querySelector('.reef-score-preview-part'),
            arrowSpan: this.scorePill.querySelector('.reef-score-arrow'),
            previewValueSpan: this.scorePill.querySelector('.reef-score-preview-value'),
        };
    }
    isScorePillAnimated() { return this.game.bga.gameui.bgaAnimationsActive() && !window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
    createCoralCounterContainer() {
        this.CoralCounterContainer = document.createElement('div');
        this.CoralCounterContainer.classList.add('coral-counter-container');
        this.CoralCounterContainer.innerHTML = `
            <div class="coral-counter" data-coral-color="pink">
                <div class="coral-counter-icon" data-coral-icon="pink"></div>
                <div class="coral-counter-text"></div>
            </div>
            <div class="coral-counter" data-coral-color="green">
                <div class="coral-counter-icon" data-coral-icon="green"></div>
                <div class="coral-counter-text"></div>
            </div>
            <div class="coral-counter" data-coral-color="yellow">
                <div class="coral-counter-icon" data-coral-icon="yellow"></div>
                <div class="coral-counter-text"></div>
            </div>
        `;
        const playerScore = this.overallPlayerBoard.querySelector('.player_score');
        playerScore.insertAdjacentElement('afterend', this.CoralCounterContainer);
    }
    displayCoralIcons() {
        const coralCounts = this.scoringData.coralCounts;
        this.CoralCounterContainer.querySelector('[data-coral-color="pink"] .coral-counter-text').textContent = coralCounts.pinkCount.toString();
        this.CoralCounterContainer.querySelector('[data-coral-color="green"] .coral-counter-text').textContent = coralCounts.greenCount.toString();
        this.CoralCounterContainer.querySelector('[data-coral-color="yellow"] .coral-counter-text').textContent = coralCounts.yellowCount.toString();
    }
    getPlayerID() { return this.playerID; }
    getPlayerName() { return this.playerName; }
    getPlayerColor() { return this.playerColor; }
    getHand() { return this.hand; }
    getAnchorCount() { return this.scoringData.anchorCount; }
}
PlayerHandler.SCORE_PILL_PART_SHOWN_CLASS = 'reef-score-preview-part-shown'; //the preview part ("→ -12": arrow and previewed number) faded in (Game.scss)
PlayerHandler.SCORE_PILL_PART_EMPTY_CLASS = 'reef-score-preview-part-empty'; //...and out of the layout with no preview, so its gap goes too
PlayerHandler.SCORE_PILL_SETTLE_MARGIN_MS = 50; //each step waits on a timer a little longer than its CSS transition, since an interrupted transition never fires transitionend

class CenterHandler {
    constructor(game, centerCardsData) {
        this.game = game;
        this.centerCardsData = centerCardsData;
        this.lastKnownPlaceability = {};
        this.centerContainer = document.querySelector('#center-container');
        for (let cardData of this.centerCardsData)
            this.centerContainer.appendChild(this.createCardContainer(cardData));
        this.centerContainer.addEventListener('click', (event) => { this.centerContainerClicked(event); });
    }
    //wraps each center a-card in a persistent, non-clipping container (a-card itself has overflow:hidden for
    //its sprite background, which would otherwise clip the unplaceable-icon poking out past the card's edge).
    //the icon element is created once here and kept around for the container's lifetime; updatePlaceability
    //only toggles a class on it, so this wrapper must survive card swaps/replacements untouched (see those
    //methods: they only ever replace/mutate the inner .a-card node, never this container).
    createCardContainer(cardData) {
        const container = document.createElement('div');
        container.className = 'center-card-container';
        container.appendChild(this.game.createCardDiv(cardData));
        const icon = document.createElement('i');
        icon.className = 'unplaceable-icon fa6 fa-anchor';
        container.appendChild(icon);
        return container;
    }
    centerContainerClicked(event) {
        if (!this.game.bga.players.isCurrentPlayerActive())
            return;
        if (!['PlayerTurn'].includes(this.game.getGameStateName()))
            return;
        if (this.game.bga.gameui.isInterfaceLocked())
            return;
        if (!event.target.classList.contains('a-card'))
            return;
        this.centerCardClicked(event.target);
    }
    centerCardClicked(cardDiv) {
        const selectedCardClass = 'selected-center-card';
        const cardWasAlreadySelected = cardDiv.classList.contains(selectedCardClass);
        this.centerContainer.querySelectorAll('div.a-card').forEach((card) => card.classList.remove(selectedCardClass));
        if (cardWasAlreadySelected) {
            this.cardsUnselected();
            return;
        }
        cardDiv.classList.add(selectedCardClass);
        this.game.centerHandler.checkBothCardsSelected(cardDiv);
    }
    checkBothCardsSelected(lastClickedCardDiv) {
        if (!this.game.myself)
            return;
        const selectedCenterCard = this.centerContainer.querySelector('.selected-center-card');
        const myHandContainer = this.game.myself.getHand().getHandContainer();
        const selectedHandCard = myHandContainer.querySelector('.selected-hand-card');
        if (!selectedCenterCard || !selectedHandCard) {
            this.cardsUnselected();
            return;
        }
        //both sides are now selected; the single-side swap preview no longer applies
        this.clearSwapPreviewHighlights();
        const cardRank = Number(selectedCenterCard.getAttribute('data-rank'));
        const handCardLocation = Number(selectedHandCard.getAttribute('data-location-in-hand'));
        const wouldBeAnchor = this.wouldBeAnchorCard(myHandContainer, handCardLocation, cardRank);
        //both cards are now the ones about to be swapped, not just previewed - glow them blue too if this exact
        //pairing would force anchor mode
        if (wouldBeAnchor) {
            selectedCenterCard.classList.add('swap-preview-anchor');
            selectedHandCard.classList.add('swap-preview-anchor');
        }
        this.game.swapLineHandler.refresh(); //after the anchor class above, since the line's colour reads it
        const swapButton = this.game.playerTurn.getSwapButton();
        if (wouldBeAnchor) {
            const anchorPenalty = (-1 - this.game.myself.getAnchorCount()).toString();
            swapButton.innerHTML = '<i class="fa6 fa-anchor"></i>&nbsp;' + _('Swap for ${anchorPenalty}').replace('${anchorPenalty}', anchorPenalty) + '&nbsp;<i class="fa6 fa-anchor"></i>';
            swapButton.classList.remove('bgabutton_blue');
            swapButton.classList.add('purple-button');
        }
        else {
            swapButton.innerHTML = this.game.isDesktop() ? _('Swap Selected Cards') : _('Swap Cards');
            swapButton.classList.remove('purple-button');
            swapButton.classList.add('bgabutton_blue');
        }
        swapButton.style.display = null;
        this.game.playerTurn.setMaxIndicatorSwapButtonVisible(true);
        this.game.playerTurn.updateBadHalfWarning(cardRank, handCardLocation, lastClickedCardDiv);
        this.refreshScorePreview();
    }
    cardsUnselected() {
        this.game.swapLineHandler.hide();
        this.game.playerTurn.getSwapButton().style.display = 'none';
        this.game.playerTurn.setMaxIndicatorSwapButtonVisible(false);
        this.game.playerTurn.clearBadHalfWarning();
        this.refreshScorePreview();
        //deselecting one side can still leave the other side selected (eg. re-clicking an already-selected center
        //card only clears that side's class, see centerCardClicked/handCardClicked), so re-derive from the DOM
        //rather than assuming "nothing selected"
        this.refreshSwapPreviewHighlights();
    }
    //whether placing a card of cardRank at cardLocation in handContainer would force anchor mode, ie. whether any
    //already-placed 'number' card on the other side of cardLocation breaks ascending order with cardRank
    wouldBeAnchorCard(handContainer, cardLocation, cardRank) {
        const cardsInHand = handContainer.querySelectorAll('[data-state-in-hand="number"]');
        for (let i = 0; i < cardsInHand.length; i++) {
            const nextCard = cardsInHand[i];
            const nextLocation = Number(nextCard.getAttribute('data-location-in-hand'));
            const nextRank = Number(nextCard.getAttribute('data-rank'));
            if (nextLocation < cardLocation && nextRank > cardRank)
                return true;
            if (nextLocation > cardLocation && nextRank < cardRank)
                return true;
        }
        return false;
    }
    //re-evaluates the swap preview from whatever is currently selected in the DOM: highlights the other side if
    //exactly one side is selected, otherwise leaves it cleared. Called after any selection change that isn't
    //itself "both sides selected" (that case is handled directly in checkBothCardsSelected). No active-turn/locked
    //check needed here: this only ever runs downstream of a click that the container's own click gating already
    //allowed through, same as the golden "selectable" glow relies on click gating rather than re-checking itself.
    refreshSwapPreviewHighlights() {
        this.clearSwapPreviewHighlights();
        if (!this.game.myself)
            return;
        const selectedCenterCard = this.centerContainer.querySelector('.selected-center-card');
        const myHandContainer = this.game.myself.getHand().getHandContainer();
        const selectedHandCard = myHandContainer.querySelector('.selected-hand-card');
        if (selectedCenterCard && !selectedHandCard)
            this.highlightHandForCenterCard(selectedCenterCard);
        else if (selectedHandCard && !selectedCenterCard)
            this.highlightCenterForHandCard(selectedHandCard);
    }
    //center card selected first: preview the swap outcome on every facedown (selectable) card in my own hand.
    //only the anchor-forcing outcome gets a class - a valid swap just keeps the default golden "selectable" glow
    highlightHandForCenterCard(centerCardDiv) {
        const cardRank = Number(centerCardDiv.getAttribute('data-rank'));
        const handContainer = this.game.myself.getHand().getHandContainer();
        const facedownHandCards = handContainer.querySelectorAll('[data-state-in-hand="facedown"]');
        facedownHandCards.forEach((handCardDiv) => {
            const cardLocation = Number(handCardDiv.getAttribute('data-location-in-hand'));
            if (this.wouldBeAnchorCard(handContainer, cardLocation, cardRank))
                handCardDiv.classList.add('swap-preview-anchor');
        });
    }
    //hand card selected first: preview the swap outcome on every card currently displayed in the center
    highlightCenterForHandCard(handCardDiv) {
        const cardLocation = Number(handCardDiv.getAttribute('data-location-in-hand'));
        const handContainer = this.game.myself.getHand().getHandContainer();
        const centerCards = this.centerContainer.querySelectorAll('.a-card');
        centerCards.forEach((centerCardDiv) => {
            const cardRank = Number(centerCardDiv.getAttribute('data-rank'));
            if (this.wouldBeAnchorCard(handContainer, cardLocation, cardRank))
                centerCardDiv.classList.add('swap-preview-anchor');
        });
    }
    //clears the preview class from every card on both sides (center and my own hand); safe to call unconditionally
    clearSwapPreviewHighlights() {
        this.centerContainer.querySelectorAll('.a-card.swap-preview-anchor').forEach((card) => card.classList.remove('swap-preview-anchor'));
        if (this.game.myself) {
            const handContainer = this.game.myself.getHand().getHandContainer();
            handContainer.querySelectorAll('.a-card.swap-preview-anchor').forEach((card) => card.classList.remove('swap-preview-anchor'));
        }
    }
    async animateCardReplace(discardedCardData, newCenterCardData) {
        const oldCenterCard = this.centerContainer.querySelector(`[data-card-id="${discardedCardData.card_id}"]`);
        this.fadeOutIcon(oldCenterCard); //the discarded card is about to fly away; its icon shouldn't linger over the empty slot mid-animation
        const oldCenterCardClone = this.game.cloneCard(oldCenterCard);
        const newCenterCardClone = this.game.cloneCard(this.game.createCardDiv(newCenterCardData));
        //flown inside the shared animation layer (above every row) rather than inside this card's own container;
        //appended in this order so the old card still renders over the incoming one, as before
        const animationLayer = this.game.getCardAnimationLayer();
        animationLayer.appendChild(newCenterCardClone);
        animationLayer.appendChild(oldCenterCardClone);
        this.game.placeOnObject(oldCenterCardClone, oldCenterCard);
        this.game.placeOnObject(newCenterCardClone, oldCenterCard);
        const newCenterCardOriginalTop = newCenterCardClone.style.top;
        const newCenterCardOriginalLeft = newCenterCardClone.style.left;
        const offscreenTop = `calc(var(--card-width) * -3 + ${parseFloat(newCenterCardOriginalTop || '0')}px)`; //relative to the slot, since the layer's origin isn't the slot's
        newCenterCardClone.style.top = offscreenTop;
        newCenterCardClone.style.left = `calc(var(--card-width) * ` + (-1 * (3 + Math.random() * 2)) + ` + ${parseFloat(oldCenterCardClone.style.left || '0')}px)`;
        oldCenterCard.style.opacity = '0';
        const pullUpAnimTime = 200;
        oldCenterCardClone.style.transition = `top ${pullUpAnimTime}ms ease`;
        oldCenterCardClone.style.top = `${parseFloat(oldCenterCardClone.style.top || '0') - 20}px`;
        await this.game.bga.gameui.wait(pullUpAnimTime + 50);
        const flyAwayAnimTime = 400;
        oldCenterCardClone.style.transition = `top ${flyAwayAnimTime}ms ease-out, left ${flyAwayAnimTime}ms ease-out`;
        oldCenterCardClone.style.top = offscreenTop;
        oldCenterCardClone.style.left = `calc(var(--card-width) * ` + (3 + Math.random() * 2) + ` + ${parseFloat(oldCenterCardClone.style.left || '0')}px)`;
        const flyInAnimTime = 400;
        newCenterCardClone.style.transition = `top ${flyInAnimTime}ms ease-in, left ${flyInAnimTime}ms ease-in`;
        newCenterCardClone.style.top = newCenterCardOriginalTop;
        newCenterCardClone.style.left = newCenterCardOriginalLeft;
        await this.game.bga.gameui.wait(Math.max(flyAwayAnimTime, flyInAnimTime));
        oldCenterCard.setAttribute('data-card-id', newCenterCardData.card_id.toString());
        oldCenterCard.setAttribute('data-rank', newCenterCardData.card_id.toString());
        oldCenterCard.setAttribute('data-suit', newCenterCardData.suit.toString());
        oldCenterCard.style.opacity = null;
        newCenterCardClone.remove();
        oldCenterCardClone.remove();
        this.refreshIcon(oldCenterCard.parentElement); //the replacement card has landed; show its icon if it needs one
        if (this.game.isSoloMode())
            this.game.soloDiscardDisplayHandler.insertCardIcon(discardedCardData);
    }
    //immediately hides a leaving card's icon, ahead of/independent from the next centerCardsPlaceability update,
    //so it doesn't linger fading over a card that's mid-flight out of its slot
    fadeOutIcon(cardDiv) {
        cardDiv.parentElement?.classList.remove('anchor-visible');
    }
    //re-applies the last known placeability to a single container's icon (eg. once a new card has finished
    //landing in it), using whatever centerCardsPlaceability was most recently received
    refreshIcon(container) {
        const cardDiv = container?.querySelector('.a-card');
        if (!cardDiv)
            return;
        const cardId = Number(cardDiv.getAttribute('data-card-id'));
        container.classList.toggle('anchor-visible', this.lastKnownPlaceability[cardId] === false);
    }
    updatePlaceability(centerCardsPlaceability) {
        this.lastKnownPlaceability = centerCardsPlaceability;
        this.centerContainer.querySelectorAll('.center-card-container').forEach((container) => this.refreshIcon(container));
    }
    //[BGA] while both cards are selected, my score pill previews my score after that swap (computed by the server, PlayerTurn
    //args); otherwise no preview. Derived from the DOM selection like the rest of the swap UI
    refreshScorePreview() {
        if (!this.game.myself)
            return;
        const selectedCenterCard = this.centerContainer.querySelector('.selected-center-card');
        const selectedHandCard = this.game.myself.getHand().getHandContainer().querySelector('.selected-hand-card');
        const swapScore = (selectedCenterCard && selectedHandCard) ? this.game.playerTurn.getSwapScore(Number(selectedCenterCard.getAttribute('data-card-id')), Number(selectedHandCard.getAttribute('data-location-in-hand'))) : null;
        if (swapScore === null)
            this.game.clearScorePreview(this.game.getMyPlayerID());
        else
            this.game.setScorePreview(this.game.getMyPlayerID(), swapScore);
    }
    getCenterContainer() { return this.centerContainer; }
}

class LogMutationObserver {
    constructor(game) {
        this.game = game;
        this.nextTimestampValue = '';
        this.observeLogs();
    }
    observeLogs() {
        let observer = new MutationObserver((mutations) => {
            mutations.forEach((mutation) => {
                if (mutation.type === 'childList') {
                    mutation.addedNodes.forEach((node) => {
                        if (node.nodeType === 1 && node.tagName.toLowerCase() === 'div' && node.classList.contains('log')) {
                            this.processLogDiv(node);
                        }
                    });
                }
            });
        });
        // Configure the MutationObserver to observe changes to the container's child nodes
        const config = {
            childList: true,
            subtree: true // Set to true if you want to observe all descendants of the container
        };
        // Start observing the container
        observer.observe($('logs'), config);
        observer.observe($('chatbar'), config); //mobile notifs
        if (g_archive_mode) { //to observe replayLogs that appears at the bottom of the page on replays
            let replayLogsObserverStarted = false;
            const replayLogsObserver = new MutationObserver((mutations, obs) => {
                for (const mutation of mutations) {
                    if (mutation.addedNodes.length) {
                        mutation.addedNodes.forEach((node) => {
                            if (!replayLogsObserverStarted && node instanceof HTMLElement && node.id.startsWith('replaylogs')) {
                                this.processLogDiv(node);
                            }
                        });
                    }
                }
            });
            replayLogsObserver.observe(document.body, { childList: true, subtree: true });
        }
    }
    processLogDiv(node) {
        const classTags = Array.from(node.querySelectorAll('*[log-class-tag]'));
        for (const classTag of classTags) {
            const logClassName = classTag.getAttribute('log-class-tag');
            let parentLog = null;
            let current = classTag;
            while (current) {
                if (current.classList.contains('gamelogreview') || current.classList.contains('log')) {
                    parentLog = current;
                    break;
                }
                current = current.parentElement;
            }
            if (parentLog)
                parentLog.classList.add('a-game-log', logClassName);
        }
        classTags.forEach(classTag => classTag.remove());
        node.querySelectorAll('.playername').forEach((playerName) => {
            playerName.setAttribute('player-color', this.game.rgbToHex(window.getComputedStyle(playerName).color));
        });
        if (this.game.isDesktop() && node.classList.contains('a-game-log')) {
            let timestamp = Array.from(node.querySelectorAll('.timestamp'));
            if (timestamp.length > 0) {
                this.nextTimestampValue = timestamp[0].innerText;
            }
            else if (this.observeLogs.hasOwnProperty('nextTimestampValue')) {
                let newTimestamp = document.createElement('div');
                newTimestamp.classList.add('timestamp');
                newTimestamp.innerHTML = this.nextTimestampValue;
                node.appendChild(newTimestamp);
            }
        }
    }
    addLogClassTag(logHTML, logClass) { return { log_html: logHTML + `<div log-class-tag="${logClass}"></div>`, log_class: logClass }; }
    //create specific log types
    createLogSwapCards(swapData) {
        const centerCardIcon = `<div class="minimised-card-icon">${this.game.createCardDiv(swapData.cardInCenter).outerHTML}</div>`;
        const handCardIcon = `<div class="minimised-card-icon">${this.game.createCardDiv(swapData.cardInHand).outerHTML}</div>`;
        let logHTML = `
            <div class="swap-cards-row">
                ${this.game.divColoredPlayer(swapData.player_id, { class: 'playername' }, false)}
                ${centerCardIcon}
                <i class="log-arrow log-arrow-exchange fa6 fa-exchange"></i>
                ${handCardIcon}
            </div>` + ' &nbsp;';
        return this.addLogClassTag(logHTML, 'swap-cards-log');
    }
    createLogCenterCardReplaced(soloCenterCardReplacement) {
        const discardedCardIcon = `<div class="minimised-card-icon">${this.game.createCardDiv(soloCenterCardReplacement.discardedCardData).outerHTML}</div>`;
        const newCenterCardIcon = `<div class="minimised-card-icon">${this.game.createCardDiv(soloCenterCardReplacement.newCenterCardData).outerHTML}</div>`;
        let logHTML = `
            <div class="center-card-replaced-row">
                <i class="log-arrow log-arrow-right-1 fa6 fa-arrow-right"></i>
                ${newCenterCardIcon}
                ${discardedCardIcon}
                <i class="log-arrow log-arrow-right-2 fa6 fa-arrow-right"></i>
            </div>` + ' &nbsp;';
        return this.addLogClassTag(logHTML, 'center-card-replaced-log');
    }
    createLogPlayerPassed(player_id) {
        let playerNameHTML = this.game.divColoredPlayer(player_id, { class: 'playername' });
        //add stop sign to player name div
        playerNameHTML = playerNameHTML.slice(0, playerNameHTML.indexOf('>') + 1) + '<i class="passed-indicator fa6 fa-ban"></i>&nbsp;' + playerNameHTML.slice(playerNameHTML.indexOf('>') + 1);
        const passText = player_id === this.game.getMyPlayerID()
            ? _('${you} pass').replace('${you}', playerNameHTML)
            : _('${playerName} passes').replace('${playerName}', playerNameHTML);
        let logHTML = `
            <div class="player-passed-row">
                ${passText}
            </div>` + ' &nbsp;';
        return this.addLogClassTag(logHTML, 'player-passed-log');
    }
}

class EndGameScoringHandler {
    constructor(game) {
        this.game = game;
        this.bodyClickHandler = null;
        this.delayAfterFadeIns = 5000;
        this.scoringRowNames = ['bannerfish', 'pufferfish', 'octopus', 'corals', 'anchor', 'soloDifficultyPenalty', 'totalScore'];
    }
    async displayEndGameScore(endGameScoring) {
        this.endGameScoring = endGameScoring;
        if (this.scoreContainer) {
            console.error('end-game-score-container already exists');
            return;
        }
        if (this.game.isSoloMode())
            this.game.soloDiscardDisplayHandler.showCardIconsContainer(false);
        document.body.classList.add('displaying-end-game-score');
        this.endGameScoring.player_scores = endGameScoring.player_scores;
        this.winner_ids = endGameScoring.winner_ids;
        document.getElementById('end-game-score-container')?.remove();
        this.scoreContainer = document.createElement('div');
        this.scoreContainer.classList.add('end-game-score-container');
        this.scoreContainer.style.opacity = '0';
        this.scoreContainer.innerHTML = `
            <div class="show-table-button" style="display: none;" title="${_('Show Scoreboard')}">
                <i class="fa6 fa6-ranking-star"></i>
            </div> 
            <div class="maximized-content"> 
                <i class="fa6 fa6-chevron-circle-left collapse-table-button" title="${_('Collapse Scoreboard')}"></i>
                <table>
                    <thead></thead>
                    <tbody></tbody>
                </table>
                <div class="fast-forward-text"></div>
                ${this.game.isSoloMode() ? `
                    <div class="solo-score-flavor-container">
                        <div class="solo-score-flavor-image" style="display: none;"></div>
                        <div class="solo-score-flavor-text" style="opacity: 0;"></div>
                    </div>
                ` : ''}
            </div>
        `;
        document.querySelector('#game_play_area').appendChild(this.scoreContainer);
        this.thead = this.scoreContainer.querySelector('thead');
        this.tbody = this.scoreContainer.querySelector('tbody');
        this.showButton = this.scoreContainer.querySelector('.show-table-button');
        this.hideButton = this.scoreContainer.querySelector('.collapse-table-button');
        this.fastForwardButton = this.scoreContainer.querySelector('.fast-forward-text');
        this.soloScoreFlavorText = this.scoreContainer.querySelector('.solo-score-flavor-text');
        this.soloScoreFlavorImage = this.scoreContainer.querySelector('.solo-score-flavor-image');
        this.fillTable();
        this.bindShowHideButtons();
        this.fastForwardButton.innerHTML = '* ' + _(this.game.clickOrTap(true) + ' anywhere to fast forward');
        const instantFadeIn = this.game.getGameStateName() === 'EndScore';
        const fadeInDuration = instantFadeIn ? 0 : 1000;
        const fadeInDelay = instantFadeIn ? 0 : 100;
        this.scoreContainer.style.transition = `opacity ${fadeInDuration}ms ease ${fadeInDelay}ms`;
        this.scoreContainer.style.opacity = '1';
        await this.game.bga.gameui.wait(fadeInDelay + fadeInDuration);
        this.scoreContainer.style.opacity = null;
        this.scoreContainer.style.transition = null;
        this.bindBodyScroll();
        await this.fadeInNextCell();
        document.body.classList.remove('displaying-end-game-score');
    }
    fillTable() {
        // Create header row with player names
        const headerRow = document.createElement('tr');
        headerRow.innerHTML = '<th class="corner-no-border-cell"></th>'; // Empty corner cell
        // Add player name columns
        for (let player_id in this.game.players) {
            const playerNameDiv = this.game.divColoredPlayer(player_id, {}, false);
            headerRow.innerHTML += `<th class="player-name-cell" player-id="${player_id}">${playerNameDiv}</th>`;
        }
        this.thead.appendChild(headerRow);
        const scoreTypeTooltips = {
            bannerfish: _('Bannerfish'),
            pufferfish: _('Pufferfish'),
            octopus: _('Octopus'),
            corals: _('Corals'),
            anchor: _('Anchor penalty'),
            soloDifficultyPenalty: _('Solo Only: -1 penalty for each facedown card left in your reef'),
            totalScore: _('Total Score'),
        };
        const iconTooltips = [];
        // Add score rows
        for (let i = 0; i < this.scoringRowNames.length; i++) {
            const row = document.createElement('tr');
            const scoreType = this.scoringRowNames[i];
            if (scoreType == 'soloDifficultyPenalty' && !this.game.isSoloMode()) {
                continue;
            }
            const isSoloDifficultyPenalty = scoreType == 'soloDifficultyPenalty';
            const iconTooltipClass = `score-type-icon-${scoreType}`;
            const iconClass = `score-type-icon ${iconTooltipClass}` + (isSoloDifficultyPenalty ? ' a-card' : '');
            const facedownAttr = isSoloDifficultyPenalty ? ' data-state-in-hand="facedown"' : '';
            const iconHTML = `<div class="${iconClass}" data-score-type="${scoreType}"${facedownAttr}></div>`;
            row.innerHTML = `
                <td class="score-type-icon-cell">
                    ${iconHTML}
                </td>`;
            for (let player_id in this.game.players) {
                const playerScore = this.endGameScoring.player_scores[player_id];
                const cellScore = playerScore[scoreType];
                row.innerHTML += `<td><div class="cell-text cell-${scoreType}" style="opacity: 0;" row-index="${i}" player-id="${player_id}">${cellScore}</div></td>`;
            }
            this.tbody.appendChild(row);
            const tooltipText = scoreTypeTooltips[scoreType];
            if (tooltipText)
                iconTooltips.push({ iconTooltipClass, iconHTML, tooltipText });
        }
        //in the bottom panel (Safari mobile), one legend for the whole table: each icon with its tooltip
        const legendHTML = '<div class="score-type-legend">' + iconTooltips.map(({ iconHTML, tooltipText }) => `<div class="score-type-legend-row">${iconHTML}<div class="bottom-tooltip-text">${tooltipText}</div></div>`).join('') + '</div>';
        for (const { iconTooltipClass, tooltipText } of iconTooltips)
            this.game.tooltipHandler.addTooltipToClass(iconTooltipClass, tooltipText, '', EndGameScoringHandler.ICON_TOOLTIP_DELAY_MS, { key: 'end-game-score-types', html: legendHTML });
    }
    bindShowHideButtons() {
        this.hideButton.addEventListener('click', () => {
            this.hideButton.style.display = 'none';
            this.scoreContainer.querySelectorAll('.maximized-content').forEach((node) => { node.style.display = 'none'; });
            this.showButton.style.display = null;
            this.scoreContainer.setAttribute('collapsed', 'true');
        });
        this.showButton.addEventListener('click', () => {
            this.hideButton.style.display = null;
            this.scoreContainer.querySelectorAll('.maximized-content').forEach((node) => { node.style.display = null; });
            this.showButton.style.display = 'none';
            this.scoreContainer.removeAttribute('collapsed');
        });
    }
    bindBodyScroll() {
        this.scoreContainer.style.transition = 'opacity 300ms ease';
        let fadeInGeneration = 0;
        // Bind scroll event listener to the body
        window.addEventListener('scroll', () => {
            const generation = ++fadeInGeneration;
            this.scoreContainer.style.opacity = '0.3';
            this.game.bga.gameui.wait(100).then(() => {
                if (generation === fadeInGeneration)
                    this.scoreContainer.style.opacity = '1';
            });
        });
    }
    async fadeInNextCell() {
        const cells = Array.from(this.tbody.querySelectorAll('.cell-text:not(.displayed)'));
        const overallContent = document.getElementById('overall-content');
        overallContent.removeEventListener('click', this.bodyClickHandler);
        if (cells.length <= Object.keys(this.game.players).length * 2) {
            this.fastForwardButton.style.transition = 'opacity 400ms ease';
            this.fastForwardButton.style.opacity = '0';
        }
        if (cells.length <= 0) { //end of score display
            const allCells = Array.from(this.tbody.querySelectorAll('.cell-text'));
            allCells.forEach((cell) => { cell.style.opacity = ''; });
            this.makeWinnersJump();
            this.setEndGamePlayerScores();
            this.displaySoloScoreFlavorText();
            if (this.winner_ids.includes(this.game.getMyPlayerID())) //show bubbles to winners
                this.game.backgroundHandler.displayMaxBubbles();
            await this.game.bga.gameui.wait(this.delayAfterFadeIns);
            return;
        }
        let cell = cells[0];
        const instantFadeIn = this.game.getGameStateName() === 'gameEnd';
        cell.classList.add('displayed');
        const fadeInDuration = instantFadeIn ? 0 : 500;
        const fadeInDelay = instantFadeIn ? 0 : 100;
        let fastForwardFadeIn;
        const fastForwarded = new Promise(resolve => { fastForwardFadeIn = resolve; });
        this.bodyClickHandler = async (event) => {
            cell.style.transition = null;
            cell.style.opacity = '1';
            fastForwardFadeIn();
        };
        overallContent.addEventListener('click', this.bodyClickHandler);
        this.addColumnTotal(cell.getAttribute('player-id'));
        cell.style.transition = `opacity ${fadeInDuration}ms ease ${fadeInDelay}ms`;
        cell.style.opacity = '1';
        await Promise.race([
            this.game.bga.gameui.wait(fadeInDelay + fadeInDuration),
            fastForwarded
        ]);
        await this.fadeInNextCell();
    }
    addColumnTotal(playerID) {
        const cells = Array.from(this.tbody.querySelectorAll(`.cell-text.displayed[player-id="${playerID}"]:not(.cell-total)`));
        let total = 0;
        cells.forEach(cell => {
            const cellValue = parseInt(cell.textContent || '0');
            const isPenalty = cell.classList.contains('cell-penalty');
            const value = isPenalty ? -1 * Math.abs(cellValue) : cellValue;
            if (!isNaN(value))
                total += value;
        });
        const totalCell = this.tbody.querySelector(`.cell-total[player-id="${playerID}"]`);
        if (totalCell) {
            totalCell.textContent = total.toString();
            totalCell.classList.add('displayed');
            totalCell.style.opacity = '1';
        }
    }
    makeWinnersJump() {
        let delay = 0;
        for (let winner_id of this.winner_ids) {
            this.game.bga.gameui.wait(delay).then(() => {
                this.thead.querySelector(`.player-name-cell[player-id="${winner_id}"]`).classList.add('jumping-text');
            });
            delay += 100 + Math.random() * 50;
        }
    }
    displaySoloScoreFlavorText() {
        if (!this.game.isSoloMode())
            return;
        const player_id = Object.keys(this.game.players)[0];
        const totalScore = this.endGameScoring.player_scores[player_id].totalScore;
        let text;
        if (totalScore >= 25) {
            text = _('Fish whisperer alert! You’ve mastered it and the Okinawa Sea calls you by name.');
            this.soloScoreFlavorImage.style.display = 'block';
        }
        else if (totalScore >= 20)
            text = _('Nice work! You glide through water like a fish, feeling the ocean’s rhythm.');
        else if (totalScore >= 15)
            text = _('Not bad! You can hold your breath, but remember: you’re still human and far away from sea experience.');
        else if (totalScore >= 10)
            text = _('Wading toes only... Sitting in the tub staring at your feet isn’t quite feeling like a fish yet!');
        else
            text = _('Splash! You prefer dry land. Maybe hiking the mountains is more your speed than diving like fish.');
        this.soloScoreFlavorText.textContent = text;
        this.soloScoreFlavorText.style.transition = 'opacity 500ms ease';
        this.soloScoreFlavorText.style.opacity = '1';
    }
    setEndGamePlayerScores() {
        for (let player_id in this.game.players)
            this.game.players[player_id].updateScoring(this.endGameScoring.player_scores[player_id]);
    }
}
EndGameScoringHandler.ICON_TOOLTIP_DELAY_MS = 400; //the score type icons' tooltips

//on Safari mobile, BGA's dijit tooltips sometimes never show on a tap, so there every tooltip becomes a section of one panel at the bottom
//of the play area instead (always shown: the player scrolls down to read it). Chrome, Firefox and Edge on iOS say CriOS / FxiOS / EdgiOS,
//not "chrome", so they match too: same WebKit underneath
const SAFARI_USER_AGENT_REGEX = /^((?!chrome|android).)*safari/i;
const BOTTOM_PANEL_ID = 'bottom-tooltips-panel';
const CARD_TOOLTIP_DELAY_MS = 400;
const REEF_PLAYER_TOOLTIP_DELAY_MS = 400;
class TooltipHandler {
    constructor(game) {
        this.game = game;
        this.bottomPanel = null;
        this.bottomSections = new Map(); //section key → its element, content and the tooltips it stands for
        this.ownerSectionKeys = new Map(); //tooltip owner (a node id, or "." + a class) → its section key
        this.usesBottomPanel = this.game.isMobile() && SAFARI_USER_AGENT_REGEX.test(navigator.userAgent);
        this.addTooltipToCards();
        this.addTooltipToReefPlayers();
    }
    //every Fugu tooltip goes through these, so one added during the game (a new card icon, a state's indicator) follows the same mode.
    //same arguments as BGA's, plus bottom (see BottomTooltipSection); delay is passed on as given, so BGA's default stays its own
    addTooltip(nodeId, helpText, actionText = '', delay, bottom) {
        if (!this.usesBottomPanel) {
            this.game.bga.gameui.addTooltip(nodeId, helpText, actionText, delay);
            return;
        }
        this.setBottomSection(nodeId, bottom !== undefined ? bottom : { key: nodeId, html: this.getTextTooltipHTML(helpText, actionText) });
    }
    addTooltipHtml(nodeId, html, delay, bottom) {
        if (!this.usesBottomPanel) {
            this.game.bga.gameui.addTooltipHtml(nodeId, html, delay);
            return;
        }
        this.setBottomSection(nodeId, bottom !== undefined ? bottom : { key: nodeId, html });
    }
    //BGA attaches a class tooltip to the elements of that class present now: call again after creating more
    addTooltipToClass(cssClass, helpText, actionText = '', delay, bottom) {
        if (!this.usesBottomPanel) {
            this.game.bga.gameui.addTooltipToClass(cssClass, helpText, actionText, delay);
            return;
        }
        this.setBottomSection('.' + cssClass, bottom !== undefined ? bottom : { key: '.' + cssClass, html: this.getTextTooltipHTML(helpText, actionText) });
    }
    addTooltipHtmlToClass(cssClass, html, delay, bottom) {
        if (!this.usesBottomPanel) {
            this.game.bga.gameui.addTooltipHtmlToClass(cssClass, html, delay);
            return;
        }
        this.setBottomSection('.' + cssClass, bottom !== undefined ? bottom : { key: '.' + cssClass, html });
    }
    removeTooltip(nodeId) {
        if (!this.usesBottomPanel) {
            this.game.bga.gameui.removeTooltip(nodeId);
            return;
        }
        this.releaseBottomSection(nodeId);
    }
    addTooltipToCards() {
        const tooltipHTML = this.getTooltipHTML();
        this.addTooltipHtmlToClass('a-card', tooltipHTML, CARD_TOOLTIP_DELAY_MS, { key: 'card-reference', html: tooltipHTML });
    }
    //the Reef title's avatar or name: the full title ("<name>'s Reef" or "Your Reef"), since the avatar has none. nothing in the bottom panel:
    //a tap on the title already switches every reef to names, which is what the tooltip tells
    addTooltipToReefPlayers() {
        for (const player_id in this.game.players) {
            const titleText = document.querySelector(`#reef-player-${player_id} .my-hand-title-text`)?.textContent || this.game.players[player_id].getPlayerName();
            this.addTooltip('reef-player-' + player_id, titleText, '', REEF_PLAYER_TOOLTIP_DELAY_MS, null);
        }
    }
    getTooltipHTML() {
        const deckLength = this.game.getDeckLength();
        const deckLengthText = _('Highest card value:') + '<br><b>' + deckLength.toString() + '</b>';
        const tooltipHTML = `
            <div class="tooltip-wrapper">
                <div class="deck-length-text">${deckLengthText}</div>
                <div class="a-card reference-card"></div>
            </div>
        `;
        return tooltipHTML;
    }
    //a plain text tooltip in the bottom panel: BGA shows the help text, then what a click does
    getTextTooltipHTML(helpText, actionText) {
        let html = '';
        if (helpText)
            html += `<div class="bottom-tooltip-text">${helpText}</div>`;
        if (actionText)
            html += `<div class="bottom-tooltip-text bottom-tooltip-action">${actionText}</div>`;
        return html;
    }
    //registering an owner again replaces its section, as BGA replaces a node's tooltip: an unchanged section is left alone
    setBottomSection(owner, section) {
        const previousKey = this.ownerSectionKeys.get(owner);
        if (previousKey !== undefined && previousKey !== section?.key)
            this.releaseBottomSection(owner);
        if (!section)
            return;
        let bottomSection = this.bottomSections.get(section.key);
        if (!bottomSection) {
            const element = document.createElement('div');
            element.className = 'bottom-tooltip-section';
            element.setAttribute('data-tooltip-key', section.key);
            this.getBottomPanel().appendChild(element);
            bottomSection = { element, html: null, owners: new Set() };
            this.bottomSections.set(section.key, bottomSection);
        }
        if (bottomSection.html !== section.html) {
            bottomSection.element.innerHTML = section.html;
            bottomSection.html = section.html;
        }
        bottomSection.owners.add(owner);
        this.ownerSectionKeys.set(owner, section.key);
    }
    releaseBottomSection(owner) {
        const key = this.ownerSectionKeys.get(owner);
        if (key === undefined)
            return;
        this.ownerSectionKeys.delete(owner);
        const bottomSection = this.bottomSections.get(key);
        if (!bottomSection)
            return;
        bottomSection.owners.delete(owner);
        if (bottomSection.owners.size > 0)
            return;
        bottomSection.element.remove();
        this.bottomSections.delete(key);
        if (this.bottomSections.size === 0) {
            this.bottomPanel?.remove();
            this.bottomPanel = null;
        }
    }
    //after everything else in the play area, so the reefs and panels stay where they are
    getBottomPanel() {
        if (!this.bottomPanel) {
            this.bottomPanel = document.createElement('div');
            this.bottomPanel.id = BOTTOM_PANEL_ID;
            document.getElementById('game_play_area').appendChild(this.bottomPanel);
        }
        return this.bottomPanel;
    }
}

const BUBBLE_AMOUNT_BY_PREF = {
    0: { maxBubbleCount: 0, minScheduleTime: 0, maxScheduleTime: 0 }, // off
    1: { maxBubbleCount: 3, minScheduleTime: 2000, maxScheduleTime: 5000 }, // low
    2: { maxBubbleCount: 8, minScheduleTime: 1000, maxScheduleTime: 2000 }, // mid
    3: { maxBubbleCount: 20, minScheduleTime: 500, maxScheduleTime: 1000 }, // intense
    4: { maxBubbleCount: 50, minScheduleTime: 150, maxScheduleTime: 350 }, // bubble bath
};
class BackgroundHandler {
    constructor(game) {
        this.game = game;
        this.activeFish = null;
        this.pufferfishJumpCount = 0;
        this.bannerfishJumpCount = 0;
        this.bannerfishDirectionAnchor = null;
        this.bannerfishProgressIncreasing = true;
        this.targetBubbleSetting = BUBBLE_AMOUNT_BY_PREF[1];
        this.bubblesInitialized = false;
        this.nextBubbleTimeout = null;
        this.latestScrollY = 0;
        this.parallaxFramePending = false;
        this.backgroundContainer = document.createElement('div');
        this.backgroundContainer.classList.add('background-container');
        document.body.insertAdjacentElement('afterbegin', this.backgroundContainer);
        //the gentle-parallax-* CSS animation already drives this element's own `transform` (translate3d + rotate),
        //and a running animation always wins the cascade over an inline style on the same property - so the
        //scroll-driven translate is applied to this dedicated wrapper instead, the same way .bubble-swing's
        //wobble is kept off the separate .bubble-pop-wrapper below
        this.backdropParallax = document.createElement('div');
        this.backdropParallax.classList.add('parallax-layer');
        this.backgroundContainer.appendChild(this.backdropParallax);
        this.backgroundBackdrop = document.createElement('div');
        this.backgroundBackdrop.classList.add('background-backdrop');
        this.backdropParallax.appendChild(this.backgroundBackdrop);
        //appended after backdropParallax and before foregroundParallax, so it starts out visually
        //covered by the foreground layer and only emerges once it rises above it while scrolling.
        //no CSS animation targets its transform, so it can be translated/rotated directly, no wrapper needed
        this.slidingPufferfish = document.createElement('div');
        this.slidingPufferfish.classList.add('sliding-pufferfish');
        this.backgroundContainer.appendChild(this.slidingPufferfish);
        //same layering as slidingPufferfish; only one of the two is shown per jump
        this.slidingBannerfish = document.createElement('div');
        this.slidingBannerfish.classList.add('sliding-bannerfish');
        this.backgroundContainer.appendChild(this.slidingBannerfish);
        //appended after backdropParallax so it renders on top of it, no z-index needed
        this.foregroundParallax = document.createElement('div');
        this.foregroundParallax.classList.add('parallax-layer');
        this.backgroundContainer.appendChild(this.foregroundParallax);
        this.backgroundForeground = document.createElement('div');
        this.backgroundForeground.classList.add('background-foreground');
        this.foregroundParallax.appendChild(this.backgroundForeground);
        this.bubblesContainer = document.createElement('div');
        this.bubblesContainer.classList.add('bubbles-container');
        //kept as a sibling, not a child, of backgroundBackdrop: backgroundBackdrop is animated with a
        //CSS transform (gentle-parallax-backdrop) and is offset/oversized relative to the viewport, and a transformed
        //ancestor becomes the containing block for position:fixed descendants - nesting bubblesContainer inside
        //it would offset bubbles away from the viewport-relative click coordinates they're placed at
        this.backgroundContainer.appendChild(this.bubblesContainer);
        this.bodyClickListener = (event) => this.onBodyClick(event);
        document.body.addEventListener('click', this.bodyClickListener);
        this.bindBodyScroll();
    }
    bindBodyScroll() {
        this.pufferfishRiseSpeed = this.game.isMobile() ? BackgroundHandler.PUFFERFISH_RISE_SPEED_MOBILE : BackgroundHandler.PUFFERFISH_RISE_SPEED_DESKTOP;
        this.pufferfishRotationSpeed = this.game.isMobile() ? BackgroundHandler.PUFFERFISH_ROTATION_SPEED_MOBILE : BackgroundHandler.PUFFERFISH_ROTATION_SPEED_DESKTOP;
        //capped at 1 so shorter windows aren't sped up past the tuned base speeds, only taller ones slowed down
        const heightFactor = Math.min(1, BackgroundHandler.PARALLAX_REFERENCE_HEIGHT / window.innerHeight);
        this.parallaxSpeedBack = BackgroundHandler.PARALLAX_SPEED_BACK * heightFactor;
        this.parallaxSpeedFront = BackgroundHandler.PARALLAX_SPEED_FRONT * heightFactor;
        //passive: the listener never calls preventDefault, so it doesn't have to wait for us before it can scroll.
        //the heavy work itself is deferred to a single rAF-batched update below, so bursts of scroll events
        //(fired far more often than the display refreshes on mobile) collapse into one style write per frame
        window.addEventListener('scroll', () => {
            this.latestScrollY = window.scrollY;
            if (this.parallaxFramePending)
                return;
            this.parallaxFramePending = true;
            requestAnimationFrame(() => this.updateParallax());
        }, { passive: true });
    }
    updateParallax() {
        this.parallaxFramePending = false;
        const scrollY = this.latestScrollY;
        //read phase: all layout-triggering reads happen up front, before any styles below are written, so this
        //never has to force a synchronous layout (and every write below is transform-only, so it can't cause
        //the *next* frame's read to force one either)
        //looked up live rather than cached: it doesn't exist yet when BackgroundHandler is constructed (added later in Game.setup)
        const playerHandsContainer = document.getElementById('player-hands-container');
        const playerHandsBottom = playerHandsContainer ? playerHandsContainer.getBoundingClientRect().bottom + scrollY : Infinity;
        //write phase
        this.backdropParallax.style.transform = `translate3d(0, ${-scrollY * this.parallaxSpeedBack}px, 0)`;
        this.foregroundParallax.style.transform = `translate3d(0, ${-scrollY * this.parallaxSpeedFront}px, 0)`;
        const scrollPastPlayerHands = Math.max(0, scrollY - (playerHandsBottom - window.innerHeight * 0.6));
        if (scrollPastPlayerHands === 0) {
            this.hideFish();
            return;
        }
        //bounces up then back down: rises for the first maxRise of travel, then retraces the same
        //distance back down to its starting position, at which point it's hidden again below
        const maxRise = window.innerWidth * (this.game.isDesktop() ? BackgroundHandler.PUFFERFISH_JUMP_DISTANCE_DESKTOP : BackgroundHandler.PUFFERFISH_JUMP_DISTANCE_MOBILE); //proportional to screen width because that's what determines the distance between ocean surface and the rocks
        const riseDistance = scrollPastPlayerHands * this.pufferfishRiseSpeed;
        if (riseDistance >= maxRise * 2) {
            this.hideFish();
            return;
        }
        const progress = riseDistance / (maxRise * 2);
        //eased bounce: quad ease-out into the top (decelerating), a short hold there, then quad ease-in
        //away from it (accelerating) back down - a linear reflection here looked like it hit an invisible
        //wall at the top instead of turning around
        const holdFraction = BackgroundHandler.PUFFERFISH_HOLD_FRACTION;
        const moveFraction = (1 - holdFraction) / 2;
        let fishY;
        if (progress < moveFraction) {
            const p = progress / moveFraction;
            fishY = -maxRise * (1 - (1 - p) * (1 - p)); //ease-out: fast start, slows into the top
        }
        else if (progress < moveFraction + holdFraction) {
            fishY = -maxRise; //hold at the top
        }
        else {
            const p = (progress - moveFraction - holdFraction) / moveFraction;
            fishY = -maxRise * (1 - p * p); //ease-in: slow start, accelerates back to the bottom
        }
        //the jump ends as soon as the fish is back behind the rocks, not only at riseDistance >= maxRise * 2 -
        //a short page may never scroll far enough to reach that end point, so the fish would never reset
        if (-fishY < maxRise * BackgroundHandler.FISH_HIDDEN_BELOW_FRACTION) {
            this.hideFish();
            return;
        }
        //picked fresh each time a fish rises out from behind the rocks, from either scroll direction,
        //then kept for the whole jump so it never swaps mid-air
        if (!this.activeFish)
            this.activeFish = this.pickNextFish();
        this.activeFish.classList.add('visible');
        //direction of travel along the jump: scrolling down runs progress 0 -> 1, scrolling up runs it 1 -> 0.
        //the anchor is the furthest progress reached in the current direction; the direction only flips once progress
        //moves back past it by more than the threshold, so a single jittery frame can't turn the fish around.
        //with no anchor yet, a fish appearing near the start must be scrolling down into it, and near the end scrolling up
        const flipThreshold = BackgroundHandler.BANNERFISH_DIRECTION_FLIP_THRESHOLD;
        if (this.bannerfishDirectionAnchor === null) {
            this.bannerfishProgressIncreasing = progress < 0.5;
            this.bannerfishDirectionAnchor = progress;
        }
        else {
            //keep pushing the anchor along while moving the current way, flip once it's reversed far enough
            const movedForward = this.bannerfishProgressIncreasing ? progress > this.bannerfishDirectionAnchor : progress < this.bannerfishDirectionAnchor;
            const reversedPastThreshold = Math.abs(progress - this.bannerfishDirectionAnchor) > flipThreshold && !movedForward;
            if (movedForward) {
                this.bannerfishDirectionAnchor = progress;
            }
            else if (reversedPastThreshold) {
                this.bannerfishProgressIncreasing = !this.bannerfishProgressIncreasing;
                this.bannerfishDirectionAnchor = progress;
            }
        }
        //pufferfish spins freely, bannerfish points along its path and only turns around during the hold.
        //getBannerfishRotation assumes progress runs forwards (north while rising, south while falling), so when it's
        //running backwards it's mirrored - the rise/fall path is symmetric around 0.5, so 1 - progress is the same jump seen forwards
        const isBannerfish = this.activeFish === this.slidingBannerfish;
        const bannerfishProgress = this.bannerfishProgressIncreasing ? progress : 1 - progress;
        const rotation = isBannerfish
            ? this.getBannerfishRotation(bannerfishProgress, moveFraction, holdFraction)
            : scrollPastPlayerHands * this.pufferfishRotationSpeed;
        //applied after the hidden check above, so both fish still hide and reset at the same point
        const activeFishY = isBannerfish ? fishY * BackgroundHandler.BANNERFISH_JUMP_HEIGHT_FACTOR : fishY;
        this.activeFish.style.transform = `translate3d(0, ${activeFishY}px, 0) rotate(${rotation}deg)`;
    }
    //balanced random pick: the fish that has jumped less gets a higher chance, growing with the gap between the counts
    pickNextFish() {
        const lessJumpedFishChanceByDiff = [0.5, 0.6, 0.75, 0.9, 0.95, 0.99]; //index = absolute count difference, last entry covers that difference or more
        const diff = this.pufferfishJumpCount - this.bannerfishJumpCount;
        const isSecondJump = this.pufferfishJumpCount + this.bannerfishJumpCount === 1; //the second jump is always the fish that hasn't jumped yet
        const lessJumpedFishChance = isSecondJump ? 1 : lessJumpedFishChanceByDiff[Math.min(Math.abs(diff), lessJumpedFishChanceByDiff.length - 1)];
        const pufferfishChance = diff > 0 ? 1 - lessJumpedFishChance : lessJumpedFishChance;
        if (Math.random() < pufferfishChance) {
            this.pufferfishJumpCount++;
            return this.slidingPufferfish;
        }
        this.bannerfishJumpCount++;
        return this.slidingBannerfish;
    }
    hideFish() {
        if (this.activeFish)
            this.activeFish.classList.remove('visible');
        this.activeFish = null;
        this.bannerfishDirectionAnchor = null;
    }
    //faces north while rising, south while falling, and turns between the two during the hold at the top.
    //driven by scroll progress rather than time, so the turn reverses if the user scrolls back up.
    //UP -> DOWN passes through 0, the image's natural upright pose, rather than flipping belly-up
    getBannerfishRotation(progress, moveFraction, holdFraction) {
        if (progress < moveFraction)
            return BackgroundHandler.BANNERFISH_ANGLE_UP;
        if (progress >= moveFraction + holdFraction)
            return BackgroundHandler.BANNERFISH_ANGLE_DOWN;
        const t = (progress - moveFraction) / holdFraction;
        const eased = t * t * (3 - 2 * t); //smoothstep: eases into and out of the turn
        return BackgroundHandler.BANNERFISH_ANGLE_UP + (BackgroundHandler.BANNERFISH_ANGLE_DOWN - BackgroundHandler.BANNERFISH_ANGLE_UP) * eased;
    }
    onBodyClick(event) {
        if (this.targetBubbleSetting.maxBubbleCount === 0)
            return;
        const hitBubble = this.getBubbleAt(event.clientX, event.clientY);
        if (hitBubble) {
            const age = Date.now() - Number(hitBubble.dataset.createdAt);
            if (age >= BackgroundHandler.POP_INVULNERABLE_MS) {
                this.popBubble(hitBubble);
                return;
            }
        }
        this.createBubble({ x: event.clientX, y: event.clientY });
    }
    getBubbleAt(x, y) {
        const bubbles = Array.from(this.bubblesContainer.children);
        for (let i = bubbles.length - 1; i >= 0; i--) {
            const bubble = bubbles[i];
            if (bubble.classList.contains('popping'))
                continue;
            //hit-test against bubble-swing rather than bubble itself: the wobble animation's translateX/rotate
            //is applied there, so only its rect reflects where the bubble is actually rendered on screen
            const swing = bubble.querySelector('.bubble-swing');
            const rect = swing.getBoundingClientRect();
            const centerX = rect.left + rect.width / 2;
            const centerY = rect.top + rect.height / 2;
            const radius = rect.width / 2;
            const dx = x - centerX;
            const dy = y - centerY;
            if (dx * dx + dy * dy <= radius * radius)
                return bubble;
        }
        return null;
    }
    popBubble(bubble) {
        bubble.classList.add('popping');
        //pop plays on its own wrapper, never on bubble-swing, so the wobble's transform is never touched
        const popWrapper = bubble.querySelector('.bubble-pop-wrapper');
        popWrapper.addEventListener('animationend', (event) => {
            if (event.target === popWrapper)
                bubble.remove();
        });
    }
    adjustBubbleAmount(prefValue) {
        this.targetBubbleSetting = BUBBLE_AMOUNT_BY_PREF[prefValue] ?? BUBBLE_AMOUNT_BY_PREF[0];
        if (!this.bubblesInitialized) {
            const initialBubbleCount = Math.floor(Math.random() * (this.targetBubbleSetting.maxBubbleCount / 2));
            for (let i = 0; i < initialBubbleCount; i++)
                this.createBubble();
            this.scheduleNextBubble();
            this.bubblesInitialized = true;
            return;
        }
        //fade out and destroy bubbles
        const bubbles = Array.from(this.bubblesContainer.querySelectorAll('.bubble'));
        while (bubbles.length > this.targetBubbleSetting.maxBubbleCount) { //remove any extra bubbles from the previous higher setting
            const randomBubbleIndex = Math.floor(Math.random() * bubbles.length);
            const bubbleToPop = bubbles[randomBubbleIndex];
            bubbles[randomBubbleIndex] = bubbles[bubbles.length - 1];
            bubbles.length--;
            const bubbleOpacity = bubbleToPop.querySelector('.bubble-opacity');
            bubbleOpacity.style.transition = 'opacity 0.2s ease-out';
            bubbleOpacity.style.opacity = '0';
            bubbleOpacity.addEventListener('transitionend', () => {
                bubbleToPop.remove();
            }, { once: true });
        }
        if (this.nextBubbleTimeout !== null)
            clearTimeout(this.nextBubbleTimeout);
        this.scheduleNextBubble();
    }
    displayMaxBubbles() {
        if (this.targetBubbleSetting.maxBubbleCount === 0)
            return;
        const highestKey = Math.max(...Object.keys(BUBBLE_AMOUNT_BY_PREF).map(Number));
        this.adjustBubbleAmount(highestKey);
        const initialBubbleCount = 20;
        let squirtDelay = 0;
        let slowDownBy = 1;
        while (squirtDelay <= 5000 + (initialBubbleCount * 1000)) {
            const slowing = (squirtDelay > 5000);
            const bubbleCount = Math.max(1, slowing ? initialBubbleCount - slowDownBy : initialBubbleCount);
            slowDownBy += 1;
            squirtDelay += slowing ? 1000 : 500;
            setTimeout(() => {
                for (let i = 0; i <= bubbleCount; i++) {
                    this.createBubble();
                }
            }, squirtDelay);
        }
    }
    scheduleNextBubble() {
        const delay = this.targetBubbleSetting.minScheduleTime + Math.random() * (this.targetBubbleSetting.maxScheduleTime - this.targetBubbleSetting.minScheduleTime);
        this.nextBubbleTimeout = setTimeout(() => {
            if (this.bubblesContainer.childElementCount < this.targetBubbleSetting.maxBubbleCount)
                this.createBubble();
            this.scheduleNextBubble();
        }, delay);
    }
    createBubble(position) {
        const bubblesInitialized = this.bubblesInitialized; //to run even if bubblesInitialized gets changed elsewhere
        const bubble = document.createElement('div');
        bubble.classList.add('bubble');
        bubble.dataset.createdAt = `${Date.now()}`;
        const bubbleOpacity = document.createElement('div');
        bubbleOpacity.classList.add('bubble-opacity');
        bubble.appendChild(bubbleOpacity);
        const popWrapper = document.createElement('div');
        popWrapper.classList.add('bubble-pop-wrapper');
        bubbleOpacity.appendChild(popWrapper);
        const swing = document.createElement('div');
        swing.classList.add('bubble-swing');
        popWrapper.appendChild(swing);
        const size = 6 + Math.random() * 34;
        const duration = 12 + Math.random() * 4;
        bubble.style.width = `${size}px`;
        bubble.style.height = `${size}px`;
        bubble.style.animationDuration = `${duration}s`;
        if (position) {
            bubble.style.left = `${position.x - size / 2}px`;
            bubble.style.top = `${position.y - size / 2}px`;
            bubble.style.bottom = 'auto';
        }
        else {
            bubble.style.left = `${Math.random() * 100}%`;
        }
        if (!bubblesInitialized)
            bubble.style.animationDelay = `${-1 * Math.random() * duration}s`;
        swing.style.setProperty('--drift', `${(Math.random() * 80) - 40}px`);
        swing.style.setProperty('--rotation', `${(Math.random() * 720) - 360}deg`);
        swing.style.setProperty('--wobble-1', `${10 + Math.random() * 20 * (Math.random() > 0.5 ? 1 : -1)}px`);
        swing.style.setProperty('--wobble-2', `${10 + Math.random() * 20 * (Math.random() > 0.5 ? 1 : -1)}px`);
        swing.style.setProperty('--wobble-3', `${10 + Math.random() * 20 * (Math.random() > 0.5 ? 1 : -1)}px`);
        swing.style.setProperty('--wobble-4', `${10 + Math.random() * 20 * (Math.random() > 0.5 ? 1 : -1)}px`);
        swing.style.animationDuration = `${duration}s`;
        bubble.addEventListener('animationend', (event) => {
            if (event.target === bubble)
                bubble.remove();
        });
        this.bubblesContainer.appendChild(bubble);
    }
}
BackgroundHandler.POP_INVULNERABLE_MS = 500;
BackgroundHandler.PARALLAX_SPEED_BACK = 0.075;
BackgroundHandler.PARALLAX_SPEED_FRONT = 0.18;
BackgroundHandler.PARALLAX_REFERENCE_HEIGHT = 500;
BackgroundHandler.PUFFERFISH_RISE_SPEED_DESKTOP = 0.75;
BackgroundHandler.PUFFERFISH_RISE_SPEED_MOBILE = 0.45;
BackgroundHandler.PUFFERFISH_ROTATION_SPEED_DESKTOP = 0.35;
BackgroundHandler.PUFFERFISH_ROTATION_SPEED_MOBILE = 0.45;
BackgroundHandler.PUFFERFISH_JUMP_DISTANCE_DESKTOP = 0.3;
BackgroundHandler.PUFFERFISH_JUMP_DISTANCE_MOBILE = 0.8;
BackgroundHandler.PUFFERFISH_HOLD_FRACTION = 0.12;
//the fish counts as hidden behind the rocks while its rise above the start position is less than this
//fraction of maxRise - tune it so the fish is fully covered by the foreground at that point
BackgroundHandler.FISH_HIDDEN_BELOW_FRACTION = 0.15;
//the image faces left, so +90 (clockwise) points it north and -90 points it south.
//nudge these if the image looks off-vertical
BackgroundHandler.BANNERFISH_ANGLE_UP = 90;
BackgroundHandler.BANNERFISH_ANGLE_DOWN = -90;
BackgroundHandler.BANNERFISH_JUMP_HEIGHT_FACTOR = 0.95; //bannerfish peaks slightly lower than the pufferfish
BackgroundHandler.BANNERFISH_DIRECTION_FLIP_THRESHOLD = 0.01; //how far progress must reverse past the anchor before the direction flips, absorbs scroll jitter

class PrefHandler {
    constructor(game, prefNameToIndex) {
        this.game = game;
        this.prefNameToIndex = prefNameToIndex;
        this.playersDisplay = PrefHandler.PLAYERS_DISPLAY_AVATAR;
        this.game.bga.userPreferences.onChange = (prefIndex, prefValue) => this.onGameUserPreferenceChanged(prefIndex, prefValue);
        for (const prefName in this.prefNameToIndex) {
            const prefIndex = this.prefNameToIndex[prefName];
            this.onGameUserPreferenceChanged(prefIndex, this.game.bga.userPreferences.get(prefIndex));
        }
        if (this.game.isSoloMode())
            this.hidePreferenceChoice(this.prefNameToIndex['show_anchored_cards']);
    }
    onGameUserPreferenceChanged(prefIndex, prefValue) {
        switch (prefIndex) {
            case this.prefNameToIndex.bubble_amount:
                this.game.backgroundHandler.adjustBubbleAmount(prefValue);
                break;
            case this.prefNameToIndex.show_anchored_cards:
                this.game.anchorCardsDisplayHandler.setPrefEnabled(prefValue === 1);
                break;
            case this.prefNameToIndex.players_display:
                this.applyPlayersDisplay(prefValue);
                break;
        }
    }
    hidePreferenceChoice(prefIndex) {
        document.querySelectorAll(`select[data-preference-id="${prefIndex}"]`).forEach(select => {
            const preferenceChoice = select.closest('.preference_choice');
            if (preferenceChoice)
                preferenceChoice.style.display = 'none';
        });
    }
    //game specific functions
    disableAnchorPreference() { this.game.bga.userPreferences.set(this.prefNameToIndex.show_anchored_cards, 0); }
    enableAnchorPreference() { this.game.bga.userPreferences.set(this.prefNameToIndex.show_anchored_cards, 1); }
    //every Reef title follows one attribute on #player-hands-container, so all of them switch together. Any value other
    //than Player name is Profile picture (the default; also a missing value, as for a spectator with no saved preference)
    applyPlayersDisplay(prefValue) {
        this.playersDisplay = prefValue == PrefHandler.PLAYERS_DISPLAY_NAME ? PrefHandler.PLAYERS_DISPLAY_NAME : PrefHandler.PLAYERS_DISPLAY_AVATAR;
        document.getElementById('player-hands-container')?.setAttribute('data-players-display', this.playersDisplay == PrefHandler.PLAYERS_DISPLAY_NAME ? 'name' : 'avatar');
    }
    //a click on any Reef title's avatar or name: switches every Reef at once and saves the choice as the preference, so
    //BGA's preferences menu shows it too. Applied here first, since saving may not be possible (a spectator who isn't logged
    //in); the onChange that follows a successful save applies the same value again, which changes nothing
    togglePlayersDisplay() {
        const newValue = this.playersDisplay == PrefHandler.PLAYERS_DISPLAY_NAME ? PrefHandler.PLAYERS_DISPLAY_AVATAR : PrefHandler.PLAYERS_DISPLAY_NAME;
        this.applyPlayersDisplay(newValue);
        try {
            this.game.bga.userPreferences.set(this.prefNameToIndex.players_display, newValue);
        }
        catch (e) {
            console.error('Could not save the "Show players as" preference', e);
        }
    }
}
//"Show players as" (gamepreferences.jsonc, pref 103): the Reef titles show each player's avatar or name
PrefHandler.PLAYERS_DISPLAY_AVATAR = 1;
PrefHandler.PLAYERS_DISPLAY_NAME = 2;

//the FLIP below hands its transition to the icon through this custom property rather than an inline transition, so Game.scss can
//add the hover transitions next to it (.anchored-card-icon) and drop them under prefers-reduced-motion: an inline transition would beat both
const ICON_FLIP_TRANSITION_PROPERTY = '--icon-flip-transition';
const ICON_TOOLTIP_DELAY_MS = 400;
class CardIconDisplayHandler {
    constructor(game, initialCards) {
        this.game = game;
        this.isDisplaying = false;
        this.cards = [...initialCards];
    }
    getHideLink() { return null; }
    setupCardIcon(cardIcon, cardData) { } //listeners on a new icon (eg. click or hover)
    getCardIconActionTooltip() { return null; } //BGA's "what happens when I click" tooltip on every icon, already translated
    //re-evaluates shouldDisplay() and creates/tears down the container accordingly; subclasses must call
    //this once after their own construction is complete, and again whenever shouldDisplay()'s inputs change (eg. a preference)
    refreshDisplay() {
        const shouldDisplayNow = this.shouldDisplay();
        if (shouldDisplayNow === this.isDisplaying)
            return;
        this.isDisplaying = shouldDisplayNow;
        if (!shouldDisplayNow) {
            this.removeCardIconTooltips();
            this.iconsContainer?.remove();
            this.iconsContainer = null;
            return;
        }
        this.createIconsContainer();
    }
    createIconsContainer() {
        const playerHandsContainer = document.querySelector('#player-hands-container');
        if (!playerHandsContainer)
            return;
        this.iconsContainer = document.createElement('div');
        this.iconsContainer.id = this.getContainerId();
        this.iconsContainer.classList.add('card-icons-display');
        this.iconsContainer.innerHTML = `<div class="container-title ${this.getTitleClass()}">${this.getTitleText()}</div>`;
        const hideLink = this.getHideLink();
        if (hideLink) {
            const hideLinkElement = document.createElement('div');
            hideLinkElement.className = 'hide-cards-link';
            hideLinkElement.innerHTML = hideLink.linkHTML;
            hideLinkElement.addEventListener('click', hideLink.onClick);
            this.iconsContainer.appendChild(hideLinkElement);
        }
        playerHandsContainer.appendChild(this.iconsContainer);
        this.updateContainerOpacity();
        for (const cardData of this.cards)
            this.renderCardIcon(cardData);
    }
    removeCardIconTooltips() {
        if (!this.iconsContainer || !this.getCardIconActionTooltip())
            return;
        for (const icon of Array.from(this.iconsContainer.querySelectorAll(`.${this.getIconClass()}[id]`)))
            this.game.tooltipHandler.removeTooltip(icon.id);
    }
    //in the bottom panel (Safari mobile), every icon shares one section: the panel's title, then what a tap does
    getCardIconBottomTooltip(actionTooltip) {
        return {
            key: this.getContainerId(),
            html: `<div class="bottom-tooltip-title">${this.getTitleText()}</div><div class="bottom-tooltip-text bottom-tooltip-action">${actionTooltip}</div>`,
        };
    }
    updateContainerOpacity() {
        const hasCards = !!this.iconsContainer.querySelector('.a-card');
        this.showCardIconsContainer(hasCards);
    }
    insertCardIcon(cardData) {
        this.cards.push(cardData);
        if (!this.isDisplaying)
            return;
        this.renderCardIcon(cardData);
    }
    renderCardIcon(cardData) {
        const iconClass = this.getIconClass();
        const existingIcons = Array.from(this.iconsContainer.children).filter(child => child.classList.contains(iconClass));
        //FLIP: record where the existing icons are before the new one shifts the centered row, so they can
        //slide into their new spot instead of jumping there
        const previousLefts = new Map(existingIcons.map(icon => [icon, icon.getBoundingClientRect().left]));
        const cardIcon = document.createElement('div');
        cardIcon.className = `${iconClass} minimised-card-icon`;
        cardIcon.setAttribute('data-rank', String(cardData.rank));
        cardIcon.style.opacity = '0';
        const dummyCard = this.game.createCardDiv(cardData);
        cardIcon.appendChild(dummyCard);
        this.setupCardIcon(cardIcon, cardData);
        const nextHigherRankIcon = existingIcons.find(existingIcon => Number(existingIcon.getAttribute('data-rank')) > cardData.rank);
        if (nextHigherRankIcon)
            this.iconsContainer.insertBefore(cardIcon, nextHigherRankIcon);
        else
            this.iconsContainer.appendChild(cardIcon);
        this.updateContainerOpacity();
        //a card is anchored or discarded once, so its number makes a unique id, which BGA tooltips need
        const actionTooltip = this.getCardIconActionTooltip();
        if (actionTooltip) {
            cardIcon.id = `${iconClass}-${cardData.card_id}`;
            this.game.tooltipHandler.addTooltip(cardIcon.id, '', actionTooltip, ICON_TOOLTIP_DELAY_MS, this.getCardIconBottomTooltip(actionTooltip));
        }
        //"transform 0s" rather than "none", which the stylesheet's transition lists can't hold next to other entries
        for (const icon of existingIcons) {
            const deltaX = previousLefts.get(icon) - icon.getBoundingClientRect().left;
            icon.style.setProperty(ICON_FLIP_TRANSITION_PROPERTY, 'transform 0s');
            icon.style.transform = deltaX ? `translateX(${deltaX}px)` : '';
        }
        requestAnimationFrame(() => requestAnimationFrame(() => {
            for (const icon of existingIcons) {
                icon.style.setProperty(ICON_FLIP_TRANSITION_PROPERTY, 'transform 300ms ease');
                icon.style.transform = '';
            }
            cardIcon.style.setProperty(ICON_FLIP_TRANSITION_PROPERTY, 'opacity 300ms ease');
            cardIcon.style.opacity = '1';
        }));
    }
    showCardIconsContainer(show) {
        if (!this.iconsContainer)
            return;
        this.iconsContainer.style.opacity = show ? '1' : null;
    }
}

class SoloDiscardDisplayHandler extends CardIconDisplayHandler {
    constructor(game, initialCards) {
        super(game, initialCards);
        this.refreshDisplay();
    }
    shouldDisplay() { return this.game.isSoloMode(); }
    getContainerId() { return 'discarded-card-icons-container'; }
    getTitleClass() { return 'discarded-cards-title'; }
    getTitleText() { return _('Discarded Cards'); }
    getIconClass() { return 'discarded-card-icon'; }
}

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
class AnchorCardsDisplayHandler extends CardIconDisplayHandler {
    constructor(game, initialCards) {
        super(game, initialCards);
        this.prefEnabled = false;
        this.hideConfirmationBox = null;
        this.locateRequestCounter = 0; //a newer request drops a flash still waiting for its scroll
        this.flashingCard = null; //one flash at a time: a new one stops the previous card's
        this.flashEndListener = null;
        this.hoveredIcon = null;
        this.hoverFlashTimeout = null;
        this.refreshDisplay();
    }
    setPrefEnabled(enabled) {
        this.prefEnabled = enabled;
        this.refreshDisplay();
    }
    shouldDisplay() { return !this.game.isSoloMode() && this.prefEnabled; }
    getContainerId() { return 'anchored-card-icons-container'; }
    getTitleClass() { return 'anchored-cards-title'; }
    getTitleText() { return _('Anchored Cards'); }
    getIconClass() { return 'anchored-card-icon'; }
    getCardIconActionTooltip() { return _('Locate in reef'); }
    //click: scroll to the card if needed, then flash it (restarting a flash hover already played). hover, with a mouse only: flash
    //once per visit after the intent delay, never scrolling, so hovering never moves the page
    setupCardIcon(cardIcon, cardData) {
        cardIcon.addEventListener('click', () => {
            this.cancelHoverFlash(); //a click within the intent delay already flashes: the timer would restart it
            this.locateCard(cardData.card_id, true);
        });
        cardIcon.addEventListener('mouseenter', () => {
            if (!window.matchMedia(HOVER_FLASH_MEDIA_QUERY).matches)
                return;
            this.cancelHoverFlash();
            this.hoveredIcon = cardIcon;
            this.hoverFlashTimeout = setTimeout(() => {
                this.hoverFlashTimeout = null;
                if (this.hoveredIcon === cardIcon && cardIcon.isConnected)
                    this.locateCard(cardData.card_id, false);
            }, HOVER_FLASH_INTENT_DELAY_MS);
        });
        cardIcon.addEventListener('mouseleave', () => {
            if (this.hoveredIcon !== cardIcon)
                return;
            this.hoveredIcon = null;
            this.cancelHoverFlash();
        });
    }
    cancelHoverFlash() {
        if (this.hoverFlashTimeout)
            clearTimeout(this.hoverFlashTimeout);
        this.hoverFlashTimeout = null;
    }
    //card_id is the card's number and every number exists once, so the id alone finds the one reef (whoever's it is) holding
    //this card. the icon's own .a-card and flying clones carry the same id, hence the scoping. purely client side, no server action
    locateCard(cardID, scrollToCard) {
        const card = document.querySelector(`#player-hands-container .a-hand-container .cards-container .a-card[data-card-id="${cardID}"]:not(.cloned-card)`);
        if (!card)
            return;
        const requestID = ++this.locateRequestCounter;
        const topInset = this.getFixedTopInset();
        if (!scrollToCard || this.isFullyOnScreen(card, topInset)) {
            this.flashCard(card);
            return;
        }
        //the margin keeps the card clear of BGA's fixed status bar and leaves room for the glow; scrollIntoView reads it
        card.style.scrollMargin = `${topInset + LOCATE_SCROLL_MARGIN_PX}px ${LOCATE_SCROLL_MARGIN_PX}px ${LOCATE_SCROLL_MARGIN_PX}px`;
        card.scrollIntoView({ behavior: this.prefersReducedMotion() ? 'auto' : 'smooth', block: 'nearest', inline: 'center' });
        this.waitForCardToSettle(card).then(() => {
            card.style.scrollMargin = '';
            if (requestID === this.locateRequestCounter)
                this.flashCard(card);
        });
    }
    //restarts the flash if it is already running: drop the class, force a reflow so the browser sees it gone, add it again.
    //the class also lifts the card's z-index over its neighbours (Game.scss), so removing it (on animationend, or when another
    //card's flash takes over) restores the resting one
    flashCard(card) {
        if (this.flashingCard !== card)
            this.stopFlash();
        card.classList.remove(CARD_FLASH_CLASS);
        void card.offsetWidth;
        card.classList.add(CARD_FLASH_CLASS);
        if (this.flashingCard === card)
            return; //its animationend listener is already on
        //only animationend: a restart cancels the running animation, and a late animationcancel would strip the class off the new one
        this.flashingCard = card;
        this.flashEndListener = (event) => {
            if (event.target === card && event.animationName.startsWith(CARD_FLASH_ANIMATION_PREFIX))
                this.stopFlash();
        };
        card.addEventListener('animationend', this.flashEndListener);
    }
    stopFlash() {
        if (!this.flashingCard)
            return;
        this.flashingCard.classList.remove(CARD_FLASH_CLASS);
        this.flashingCard.removeEventListener('animationend', this.flashEndListener);
        this.flashingCard = null;
        this.flashEndListener = null;
    }
    isFullyOnScreen(card, topInset) {
        const rect = card.getBoundingClientRect();
        return rect.top >= topInset && rect.bottom <= window.innerHeight && rect.left >= 0 && rect.right <= window.innerWidth;
    }
    //how much of the viewport's top BGA's status bar covers once it sticks while scrolling (0 when it scrolls with the page)
    getFixedTopInset() {
        const pageTitle = document.getElementById('page-title');
        if (!pageTitle)
            return 0;
        const position = getComputedStyle(pageTitle).position;
        if (position !== 'fixed' && position !== 'sticky')
            return 0;
        return Math.max(0, pageTitle.getBoundingClientRect().bottom);
    }
    //a smooth scroll gives no reliable end event everywhere (no scrollend on older Safari), so watch the card itself until it stops moving
    waitForCardToSettle(card) {
        return new Promise(resolve => {
            const startTime = performance.now();
            let lastTop = NaN, lastLeft = NaN, stableFrames = 0;
            const step = (now) => {
                const rect = card.getBoundingClientRect();
                stableFrames = (rect.top === lastTop && rect.left === lastLeft) ? stableFrames + 1 : 0;
                lastTop = rect.top;
                lastLeft = rect.left;
                if (stableFrames >= LOCATE_SCROLL_STABLE_FRAMES || now - startTime >= LOCATE_SCROLL_MAX_WAIT_MS)
                    resolve();
                else
                    requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
        });
    }
    getHideLink() {
        return {
            linkHTML: '<u>' + _('Hide') + '</u> &nbsp; <i class="fa6 fa-times-circle"></i>',
            onClick: () => {
                this.game.prefHandler.disableAnchorPreference();
                this.game.bga.gameui.wait(PRE_SCROLL_DELAY_MS)
                    .then(() => this.scrollToTop(SCROLL_TO_TOP_DURATION_MS))
                    .then(() => this.game.bga.gameui.wait(POST_SCROLL_DELAY_MS))
                    .then(() => this.showHideConfirmationBox());
            }
        };
    }
    scrollToTop(durationMs) {
        return new Promise(resolve => {
            const startY = window.scrollY;
            if (startY === 0) {
                resolve();
                return;
            }
            const startTime = performance.now();
            const step = (now) => {
                const progress = Math.min((now - startTime) / durationMs, 1);
                const eased = 1 - Math.pow(1 - progress, 2);
                window.scrollTo(0, startY * (1 - eased));
                if (progress < 1)
                    requestAnimationFrame(step);
                else
                    resolve();
            };
            requestAnimationFrame(step);
        });
    }
    showHideConfirmationBox() {
        this.hideConfirmationBox?.destroy();
        this.hideConfirmationBox = null;
        const menuWheel = document.querySelector('#ingame_menu_wheel');
        if (!menuWheel)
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
    prefersReducedMotion() { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
}

const SWAP_LINE_THICKNESS = 3; //px
const SWAP_LINE_DASH_LENGTH = 12; //px
const SWAP_LINE_GAP_LENGTH = 8; //px
const SWAP_LINE_SPEED = 8; //px per second
const SWAP_LINE_OPACITY = 0.5; //0 to 1
const SWAP_LINE_MOBILE_INSET_X = 8; //px, distance from the reef card's left edge
const SWAP_LINE_MOBILE_INSET_Y = 0; //px, distance down from the reef card's top edge
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
//draws the marching dashed line between the two cards selected for a swap. Display only: the selection itself lives in
//the DOM (the selected-center-card/selected-hand-card classes), and refresh() re-derives everything from there, so the
//overlay and its listeners only exist while both cards are selected
class SwapLineHandler {
    constructor(game) {
        this.game = game;
        this.overlay = null;
        this.line = null;
        this.resizeObserver = null;
        this.mutationObserver = null;
        this.pendingFrame = null;
        //a single frame can bring several triggers at once (eg. a resize also fires the observers), so they're coalesced
        this.scheduleRefresh = () => {
            if (this.pendingFrame !== null)
                return;
            this.pendingFrame = requestAnimationFrame(() => {
                this.pendingFrame = null;
                this.refresh();
            });
        };
    }
    //draws or moves the line if both cards are selected, otherwise removes it
    refresh() {
        const centerCard = this.game.centerHandler.getCenterContainer().querySelector('.selected-center-card');
        const handCard = this.game.myself?.getHand().getHandContainer().querySelector('.selected-hand-card');
        if (!centerCard || !handCard) {
            this.hide();
            return;
        }
        if (!this.overlay)
            this.create();
        //CenterHandler puts this class on both selected cards when the pairing would force anchor mode, which is what turns their glow blue
        this.overlay.classList.toggle('anchor-placement', centerCard.classList.contains('swap-preview-anchor'));
        const overlayRect = this.game.getPos(this.overlay);
        const centerCardRect = this.game.getPos(centerCard);
        const handCardRect = this.game.getPos(handCard);
        //runs from the upper card's bottom edge to the lower card's top edge, going by where the cards actually are
        //rather than by which container they're in, so it holds up if the layout changes
        const centerCardIsUpper = centerCardRect.top + centerCardRect.height / 2 <= handCardRect.top + handCardRect.height / 2;
        const centerCardEdgeY = centerCardIsUpper ? centerCardRect.top + centerCardRect.height : centerCardRect.top;
        const handCardEdgeY = centerCardIsUpper ? handCardRect.top : handCardRect.top + handCardRect.height;
        //mobile reef cards overlap so that only their left part shows, so the line aims for the top-left corner instead of the top centre
        const aimForMobileCorner = this.game.isMobile() && centerCardIsUpper;
        const handCardX = aimForMobileCorner ? handCardRect.left + SWAP_LINE_MOBILE_INSET_X : handCardRect.left + handCardRect.width / 2;
        const handCardY = aimForMobileCorner ? handCardEdgeY + SWAP_LINE_MOBILE_INSET_Y : handCardEdgeY;
        this.line.setAttribute('x1', (centerCardRect.left + centerCardRect.width / 2 - overlayRect.left).toString());
        this.line.setAttribute('y1', (centerCardEdgeY - overlayRect.top).toString());
        this.line.setAttribute('x2', (handCardX - overlayRect.left).toString());
        this.line.setAttribute('y2', (handCardY - overlayRect.top).toString());
    }
    //safe to call unconditionally
    hide() {
        if (!this.overlay)
            return;
        if (this.pendingFrame !== null)
            cancelAnimationFrame(this.pendingFrame);
        this.pendingFrame = null;
        this.resizeObserver.disconnect();
        this.mutationObserver.disconnect();
        window.removeEventListener('resize', this.scheduleRefresh);
        window.removeEventListener('scroll', this.scheduleRefresh, { capture: true });
        this.game.bga.gameArea.getElement().removeEventListener('transitionend', this.scheduleRefresh);
        this.overlay.remove();
        this.overlay = null;
        this.line = null;
    }
    create() {
        const patternLength = SWAP_LINE_DASH_LENGTH + SWAP_LINE_GAP_LENGTH;
        this.overlay = document.createElementNS(SVG_NAMESPACE, 'svg');
        this.overlay.id = 'swap-line-overlay';
        this.overlay.setAttribute('aria-hidden', 'true');
        this.overlay.style.setProperty('--swap-line-thickness', `${SWAP_LINE_THICKNESS}px`);
        this.overlay.style.setProperty('--swap-line-opacity', `${SWAP_LINE_OPACITY}`);
        this.overlay.style.setProperty('--swap-line-dash-length', `${SWAP_LINE_DASH_LENGTH}px`);
        this.overlay.style.setProperty('--swap-line-gap-length', `${SWAP_LINE_GAP_LENGTH}px`);
        //one loop moves the dashes by exactly one pattern length, so it stays seamless at any speed
        this.overlay.style.setProperty('--swap-line-end-offset', `${-patternLength}px`);
        this.overlay.style.setProperty('--swap-line-duration', `${patternLength / SWAP_LINE_SPEED}s`);
        this.line = document.createElementNS(SVG_NAMESPACE, 'line');
        this.overlay.appendChild(this.line);
        const gameArea = this.game.bga.gameArea.getElement();
        const centerContainer = this.game.centerHandler.getCenterContainer();
        const cardsContainer = this.game.myself.getHand().getHandContainer().querySelector('.cards-container');
        gameArea.appendChild(this.overlay);
        window.addEventListener('resize', this.scheduleRefresh);
        window.addEventListener('scroll', this.scheduleRefresh, { capture: true, passive: true }); //capture: scroll events don't bubble, and this also catches inner scrollable ancestors
        //a card can slide (eg. a reef's margin-top shift) without anything being resized, so settle on its final position once it lands
        gameArea.addEventListener('transitionend', this.scheduleRefresh);
        //the game area also covers anything above the reef changing height and pushing it down
        this.resizeObserver = new ResizeObserver(this.scheduleRefresh);
        [gameArea, centerContainer, cardsContainer].forEach((element) => this.resizeObserver.observe(element));
        //cards can move without any container resizing: HandHandler spaces mobile reefs through inline margins, and a
        //card being replaced changes nothing about the row's size. class is watched too, in case a selection gets
        //cleared by something other than a click, eg. a swap arriving as a notification (animateCardSwap)
        this.mutationObserver = new MutationObserver(this.scheduleRefresh);
        [centerContainer, cardsContainer].forEach((element) => this.mutationObserver.observe(element, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] }));
    }
}

class Game {
    constructor(bga) {
        this.players = {};
        this.localCardIDCounter = 1;
        this.autoClickTimeouts = {};
        this.autoClickIncrement = 1;
        console.log('fugu constructor');
        this.bga = bga;
        // Declare the State classes
        this.playerTurn = new PlayerTurn(this, bga);
        this.bga.states.register('PlayerTurn', this.playerTurn);
        // Uncomment the next line to show debug informations about state changes in the console. Remove before going to production!
        // this.bga.states.logger = console.log;
        // Here, you can init the global variables of your user interface
        // Example:
        // this.myGlobalValue = 0;
    }
    /*
        setup:
        
        This method must set up the game user interface according to current game situation specified
        in parameters.
        
        The method is called each time the game interface is displayed to a player, ie:
        _ when the game starts
        _ when a player refreshes the game page (F5)
        
        "gamedatas" argument contains all datas retrieved by your "getAllDatas" PHP method.
    */
    setup(gamedatas) {
        console.log("Starting game setup");
        this.gamedatas = gamedatas;
        document.body.setAttribute('data-player-count', Object.keys(gamedatas.players).length.toString());
        this.backgroundHandler = new BackgroundHandler(this);
        this.bga.gameArea.getElement().insertAdjacentHTML('beforeend', `
            <div id="center-container"></div>
            <div id="player-hands-container"></div>
            <div id="card-animation-layer"></div>
        `);
        this.myPlayerID = this.bga.players.getCurrentPlayerId();
        this.centerHandler = new CenterHandler(this, gamedatas.cardsInCenter);
        this.swapLineHandler = new SwapLineHandler(this);
        this.endGameScoringHandler = new EndGameScoringHandler(this);
        // Setting up player boards
        for (let player_id in gamedatas.players) {
            const { name, color, score, player_no, player_game_ended, scoring_data } = this.gamedatas.players[player_id];
            const playerHandData = gamedatas.cardsInHands[parseInt(player_id)] || [];
            this.players[player_id] = new PlayerHandler(this, parseInt(player_id), name, color, player_no, playerHandData, player_game_ended, scoring_data);
        }
        if (this.players.hasOwnProperty(this.myPlayerID)) {
            this.myself = this.players[this.myPlayerID];
            this.myself.getHand().setHandTitle(_('Your Reef'));
            this.myself.getHand().setMyHand(true);
            this.bga.gameArea.getElement().style.setProperty('--swap-color', '#' + this.gamedatas.players[this.myPlayerID].color);
            if (this.getGameStateName() === 'gameEnd') //a finished table, even one that ended without every player's game_ended being set
                this.myself.getHand().setGameEnded(true);
            for (let next_player_id of gamedatas.playerorder) {
                const nextHandContainer = this.players[next_player_id].getHand().getHandContainer();
                nextHandContainer.parentElement.append(nextHandContainer);
            }
        }
        this.logMutationObserver = new LogMutationObserver(this);
        this.tooltipHandler = new TooltipHandler(this);
        this.soloDiscardDisplayHandler = new SoloDiscardDisplayHandler(this, gamedatas.discardedCards);
        this.anchorCardsDisplayHandler = new AnchorCardsDisplayHandler(this, gamedatas.anchoredCards);
        this.prefHandler = new PrefHandler(this, gamedatas.pref_names);
        this.bga.gameui.onScreenWidthChange = () => this.onScreenWidthChange();
        if (gamedatas.hasOwnProperty('endGameScoring'))
            this.endGameScoringHandler.displayEndGameScore(gamedatas.endGameScoring);
        // Setup game notifications to handle (see "setupNotifications" method below)
        this.setupNotifications();
        console.log("Ending game setup");
    }
    ///////////////////////////////////////////////////
    //// Utility methods
    /*
    
        Here, you can defines some utility methods that you can use everywhere in your javascript
        script. Typically, functions that are used in multiple state classes or outside a state class.
    
    */
    bgaFormatText(log, args) {
        try {
            log = _(log);
            if (log && args && !args.processed) {
                args.processed = true;
                // list of special keys we want to replace with images
                const keys = ['SWAP_NOTIF_STR', 'CENTER_CARD_REPLACED_STR', 'PLAYER_PASSED_STR'];
                for (let key of keys) {
                    if (key in args) {
                        if (key == 'SWAP_NOTIF_STR')
                            log = this.logMutationObserver.createLogSwapCards(args['swapData']).log_html;
                        else if (key == 'CENTER_CARD_REPLACED_STR')
                            log = this.logMutationObserver.createLogCenterCardReplaced(args['soloCenterCardReplacement']).log_html;
                        else if (key == 'PLAYER_PASSED_STR')
                            log = this.logMutationObserver.createLogPlayerPassed(args['player_id']).log_html;
                    }
                }
            }
        }
        catch (e) {
            console.error(log, args, "Exception thrown", e.stack);
        }
        return { log, args };
    }
    divYou(attributes = {}) {
        let color = this.gamedatas.players[this.myPlayerID].color;
        let color_bg = "";
        if (this.gamedatas.players[this.myPlayerID] && this.gamedatas.players[this.myPlayerID].color_back) {
            color_bg = "background-color:#" + this.gamedatas.players[this.myPlayerID.toString()].color_back + ";";
        }
        attributes['player-color'] = color;
        let html = "<span style=\"font-weight:bold;color:#" + color + ";" + color_bg + "\" " + this.getAttributesHTML(attributes) + ">" + _("You") + "</span>";
        return html;
    }
    divColoredPlayer(player_id, attributes = {}, detectYou = true) {
        if (detectYou && parseInt(player_id) === this.myPlayerID)
            return this.divYou(attributes);
        player_id = player_id.toString();
        let color = this.gamedatas.players[player_id].color;
        let color_bg = "";
        if (this.gamedatas.players[player_id] && this.gamedatas.players[player_id].color_back) {
            color_bg = "background-color:#" + this.gamedatas.players[player_id].color_back + ";";
        }
        attributes['player-color'] = color;
        let html = "<span style=\"color:#" + color + ";" + color_bg + "\" " + this.getAttributesHTML(attributes) + ">" + this.gamedatas.players[player_id].name + "</span>";
        return html;
    }
    getAttributesHTML(attributes) { return Object.entries(attributes || {}).map(([key, value]) => `${key}="${value}"`).join(' '); }
    createCardDiv(cardData) {
        let aCard = document.createElement('div');
        aCard.className = 'a-card';
        aCard.setAttribute('data-suit', cardData.suit);
        aCard.setAttribute('id', 'an-id-required-for-tooltips-' + this.localCardIDCounter);
        this.localCardIDCounter++;
        if ('rank' in cardData)
            aCard.setAttribute('data-rank', String(cardData.rank));
        aCard.setAttribute('data-card-id', String(cardData.card_id));
        return aCard;
    }
    cloneCard(card) {
        const cardClone = card.cloneNode(true);
        cardClone.classList.add('cloned-card');
        return cardClone;
    }
    placeOnObject(mobileObj, targetObj, forceBoundingClientRect = false) {
        mobileObj.style.left = '0px';
        mobileObj.style.top = '0px';
        // Get current positions
        const mobileWithinPageContent = document.getElementById('page-content').contains(mobileObj);
        const targetWithinPageContent = document.getElementById('page-content').contains(targetObj);
        let targetRect = mobileWithinPageContent ? this.getPos(targetObj) : targetObj.getBoundingClientRect();
        let mobileRect = targetWithinPageContent ? this.getPos(mobileObj) : mobileObj.getBoundingClientRect();
        if (forceBoundingClientRect) {
            targetRect = targetObj.getBoundingClientRect();
            mobileRect = mobileObj.getBoundingClientRect();
        }
        // Calculate the difference in position
        const deltaX = targetRect.left - mobileRect.left;
        const deltaY = targetRect.top - mobileRect.top;
        // Get current position values
        const currentLeft = parseFloat(mobileObj.style.left || '0');
        const currentTop = parseFloat(mobileObj.style.top || '0');
        // Apply the position difference to current position
        mobileObj.style.left = (currentLeft + deltaX) + 'px';
        mobileObj.style.top = (currentTop + deltaY) + 'px';
    }
    rgbToHex(rgb) {
        const match = rgb.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/);
        if (!match) {
            console.error('-- rgb --', rgb);
            throw new Error("Invalid RGB format");
        }
        // Convert each component to a two-character hexadecimal
        const [, r, g, b] = match;
        return [r, g, b]
            .map((num) => {
            const hex = parseInt(num, 10).toString(16);
            return hex.padStart(2, '0'); // Ensure two digits
        })
            .join(''); // Combine into a single string
    }
    getPos(node) {
        let pos = this.bga.gameui.getBoundingClientRectIgnoreZoom(node);
        return pos;
    }
    onScreenWidthChange() {
        for (let player_id in this.players)
            this.players[player_id].getHand().recomputeMobileCardSpacing();
    }
    isDesktop() { return document.body.classList.contains('desktop_version'); }
    isMobile() { return document.body.classList.contains('mobile_version'); }
    clickOrTap(capitalized = false) { if (capitalized) {
        return this.capitalizeFirstLetter(this.clickOrTap());
    } return this.isDesktop() ? 'click' : 'tap'; }
    capitalizeFirstLetter(str) { return `${str[0].toUpperCase()}${str.slice(1)}`; }
    updateStatusText(statusText) { $('gameaction_status').innerHTML = statusText; $('pagemaintitletext').innerHTML = statusText; }
    getGameStateName() { return this.gamedatas.gamestate.name; }
    //end utility
    /**
     * Sets up auto-click functionality for a button after a timeout period
     * @param button - The button HTML element to auto-click
     * @param timeoutDuration - Optional base duration in ms before auto-click occurs (default: 5000)
     * @param randomIncrement - Optional random additional ms to add to timeout (default: 2000)
     * @param autoClickID - Optional ID for the auto-click events, multiple buttons can therefore point to the same autoClick event
     * @param onAnimationEnd - Optional callback that returns boolean to control if click should occur (default: true)
     */
    setAutoClick(button, timeoutDuration = 5000, randomIncrement = 2000, autoClickID = null, onAnimationEnd = () => true) {
        const totalDuration = timeoutDuration + Math.random() * randomIncrement;
        if (!autoClickID)
            autoClickID = 'auto-click-' + this.autoClickIncrement++;
        this.autoClickTimeouts[autoClickID] = this.autoClickTimeouts[autoClickID] || [];
        button.style.setProperty('--bga-autoclick-timeout-duration', `${totalDuration}ms`);
        button.classList.add('bga-autoclick-button');
        const stopDoubleTrigger = () => {
            if (!this.autoClickTimeouts[autoClickID])
                return;
            this.autoClickTimeouts[autoClickID].forEach(timeout => clearTimeout(timeout));
            delete this.autoClickTimeouts[autoClickID];
        };
        button.addEventListener('click', stopDoubleTrigger, true);
        const timeout = setTimeout(() => {
            stopDoubleTrigger();
            if (!document.body.contains(button))
                return;
            const customEventResult = onAnimationEnd();
            if (customEventResult)
                button.click();
        }, totalDuration);
        this.autoClickTimeouts[autoClickID].push(timeout);
        return timeout;
    }
    isSoloMode() { return this.bga.gameui.is_solo; }
    getDeckLength() { return this.gamedatas.deckLength; }
    getCardAnimationLayer() { return document.getElementById('card-animation-layer'); }
    getMyPlayerID() { return this.myPlayerID; }
    setScorePreview(playerID, newScore) { this.players[playerID]?.setScorePreview(newScore); } //PlayerHandler.setScorePreview
    clearScorePreview(playerID) { this.players[playerID]?.clearScorePreview(); }
    ///////////////////////////////////////////////////
    //// Reaction to cometD notifications
    /*
        setupNotifications:
        
        In this method, you associate each of your game notifications with your local method to handle it.
        
        Note: game notification names correspond to "bga->notify->all" calls in your Game.php file.
    
    */
    setupNotifications() {
        console.log('notifications subscriptions setup');
        // automatically listen to the notifications, based on the `notif_xxx` function on this class. 
        // Uncomment the logger param to see debug information in the console about notifications.
        this.bga.notifications.setupPromiseNotifications({
        // logger: console.log
        });
    }
    // Add the notification handlers
    async notif_pass(args) {
        this.players[args.player_id].setGameEnded(true, args.everyone_ended); //dont darken player controls if all players have ended the game
    }
    async notif_cardsSwapped(args) {
        const swapData = args.swapData;
        const swappingPlayer = this.players[swapData.player_id];
        //the new score before the cards move, so the score pill changes (a preview shrinking back, or an opponent's new
        //score) while they move rather than once they have landed. The board counter, anchor count and coral counters
        //go with it, as updateScoring is the one way in
        swappingPlayer.updateScoring(args.updatedScore);
        await swappingPlayer.getHand().animateCardSwap(swapData.handCardLocation, swapData.cardInCenter, swapData.cardInHand, swapData.newStateInHand);
        swappingPlayer.getHand().updateMobileCardSpacing();
        if (swapData.newStateInHand === 'anchor')
            this.anchorCardsDisplayHandler.insertCardIcon(swapData.cardInCenter);
        this.tooltipHandler.addTooltipToCards();
        if (args.player_game_ended)
            swappingPlayer.setGameEnded(true, args.everyone_ended); //dont darken player controls if all players have ended the game
    }
    async notif_centerCardReplaced(args) {
        if (!this.isSoloMode())
            return;
        await this.centerHandler.animateCardReplace(args.soloCenterCardReplacement.discardedCardData, args.soloCenterCardReplacement.newCenterCardData);
    }
    async notif_displayEndGameScoring(args) {
        console.log('notif_displayEndGameScoring', args);
        this.updateStatusText(_('Reef scores coming up!'));
        //NextPlayer re-scores everyone at the end through playerScore->set, whose framework notif updates BGA's counter
        //but not updateScoring: these are the same scores, so the boards and score pills stay in step with it
        for (let player_id in args.endGameScoring.player_scores)
            this.players[player_id]?.updateScoring(args.endGameScoring.player_scores[player_id]);
        await this.endGameScoringHandler.displayEndGameScore(args.endGameScoring);
    }
}

export { Game };
