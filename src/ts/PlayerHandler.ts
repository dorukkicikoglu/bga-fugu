import { Game } from "./Game";
import { HandHandler } from "./HandHandler";

export class PlayerHandler{
    private static readonly SCORE_PILL_PART_SHOWN_CLASS = 'reef-score-preview-part-shown'; //the preview part ("→ -12") faded in (Game.scss)
    private static readonly SCORE_PILL_SETTLE_MARGIN_MS = 50; //each step waits on a timer a little longer than its CSS transition, since an interrupted transition never fires transitionend

    private overallPlayerBoard: HTMLDivElement;
    private scoreCounter: Counter;
    private anchorTextDiv: HTMLDivElement;
    private hand: HandHandler;
    private CoralCounterContainer: HTMLDivElement;
    private scorePill: HTMLSpanElement;
    private scorePreview: number | null = null; //setScorePreview: shown on the score pill until cleared or a real score comes in
    private scorePillAnimationID = 0; //bumped by every pill change, so the pending step of an interrupted animation does nothing
    private scorePillTarget: string | null = null; //the content last asked for (setScorePillContent): the DOM lags behind it while a step is pending

	constructor(private game: Game, private playerID: number, private playerName: string, private playerColor: string, private playerNo: number, private playerHandData: CardInHand[], private player_game_ended: boolean, private scoringData: PlayerScore) {
        this.overallPlayerBoard = this.game.bga.playerPanels.getElement(this.playerID).closest('.player-board');

        const star = this.overallPlayerBoard.querySelector('.fa-star');
        if(star){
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

    public setGameEnded(gameEnded: boolean, skipDarkening: boolean): void {
        this.player_game_ended = gameEnded;
        this.hand.setGameEnded(gameEnded); //before the early return: everyone having ended skips the darkening, not this
        if(!gameEnded || skipDarkening)
            return;

        this.overallPlayerBoard.classList.add('game-ended-player-board');
        this.hand.getHandContainer().classList.add('game-ended-player-hand');
    }

    public updateScoring(updatedScoring: PlayerScore): void {
        this.scoringData = updatedScoring;
        this.scoreCounter.toValue(this.scoringData.totalScore);
        this.scorePreview = null; //a real score replaces any preview
        this.refreshScorePill();

        if(this.anchorTextDiv)
            this.anchorTextDiv.innerText = this.scoringData.anchorCount.toString();

        this.displayCoralIcons();
    }

    //[BGA] the Reef's score pill shows scoringData.totalScore, the board counter's value, so there is one source of
    //truth. A preview only covers it: the real score and the previewed one, "-13 → -12", on a hollow pill (.score-preview in
    //Game.scss), until cleared or until updateScoring brings the real one
    public setScorePreview(previewScore: number): void{
        this.scorePreview = previewScore;
        this.refreshScorePill();
    }

    public clearScorePreview(): void{
        if(this.scorePreview === null)
            return;
        this.scorePreview = null;
        this.refreshScorePill();
    }

    private refreshScorePill(): void{
        this.setScorePillContent(String(this.scoringData.totalScore), this.scorePreview === null ? null : `→ ${this.scorePreview}`);
    }

    //the score pill's only way to change content. Switching between the real score and a preview, or between two previews,
    //animates its width: anchored by its right edge, it grows and shrinks to the left (overflow hidden). The preview part never
    //shows clipped: it fades out before the pill shrinks (or grows for a longer preview) and fades in once the pill has grown.
    //A change during an animation starts from the pill's current width. A real score changing with no preview change, reduced
    //motion and BGA skipping animations (replays, fast-forward) get the final state at once
    private setScorePillContent(valueText: string, previewText: string | null): void{
        const target = valueText + '|' + (previewText ?? '');
        if(target === this.scorePillTarget)
            return; //asked again for the same content: leave a running animation alone
        this.scorePillTarget = target;

        const valueSpan = this.scorePill.querySelector('.reef-score-value') as HTMLSpanElement;
        const previewPart = this.scorePill.querySelector('.reef-score-preview-part') as HTMLSpanElement;
        const previewChanges = previewPart.textContent !== (previewText ?? ''); //against what shows: back to it mid-fade-out, it just fades in again
        const animationID = ++this.scorePillAnimationID;
        this.scorePill.classList.toggle('score-preview', previewText !== null); //colors fade in CSS; the border and padding swap keeps the size

        if(!previewChanges || !this.isScorePillAnimated()){
            valueSpan.textContent = valueText;
            previewPart.textContent = previewText ?? '';
            previewPart.classList.toggle(PlayerHandler.SCORE_PILL_PART_SHOWN_CLASS, previewText !== null);
            this.scorePill.style.width = '';
            return;
        }

        const partVisible = parseFloat(getComputedStyle(previewPart).opacity) > 0;
        const mustFadeOutFirst = partVisible && (previewText === null || this.measureScorePillWidth(valueText, previewText) > parseFloat(getComputedStyle(this.scorePill).width));
        if(!mustFadeOutFirst){
            this.resizeScorePill(animationID, valueText, previewText);
            return;
        }

        previewPart.classList.remove(PlayerHandler.SCORE_PILL_PART_SHOWN_CLASS);
        setTimeout(() => {
            if(animationID === this.scorePillAnimationID)
                this.resizeScorePill(animationID, valueText, previewText);
        }, this.getScorePillDurationMs('--score-pill-fade-duration') + PlayerHandler.SCORE_PILL_SETTLE_MARGIN_MS);
    }

    //the width transition itself: the current width (mid-animation too) set explicitly, the new content measured at auto,
    //then the new width set, which the CSS transition animates: over the expand duration when growing, the shorter collapse
    //one when shrinking (--score-pill-width-duration, which the width transition reads). Back to auto once it has ended, then
    //the preview part fades in
    private resizeScorePill(animationID: number, valueText: string, previewText: string | null): void{
        const previewPart = this.scorePill.querySelector('.reef-score-preview-part') as HTMLSpanElement;
        const fromWidth = getComputedStyle(this.scorePill).width;

        (this.scorePill.querySelector('.reef-score-value') as HTMLSpanElement).textContent = valueText;
        previewPart.textContent = previewText ?? '';
        this.scorePill.style.width = ''; //auto cancels a running width transition (auto doesn't interpolate), so the read below is the new content's width
        const toWidth = getComputedStyle(this.scorePill).width;

        const durationProperty = parseFloat(toWidth) < parseFloat(fromWidth) ? '--score-pill-collapse-duration' : '--score-pill-resize-duration';
        const durationMs = this.getScorePillDurationMs(durationProperty);
        this.scorePill.style.setProperty('--score-pill-width-duration', durationMs + 'ms');

        this.scorePill.style.width = fromWidth;
        void this.scorePill.offsetWidth; //commit the start width (and duration), so the end width below transitions from it
        this.scorePill.style.width = toWidth;

        setTimeout(() => {
            if(animationID !== this.scorePillAnimationID)
                return;
            this.scorePill.style.width = '';
            previewPart.classList.toggle(PlayerHandler.SCORE_PILL_PART_SHOWN_CLASS, previewText !== null);
        }, durationMs + PlayerHandler.SCORE_PILL_SETTLE_MARGIN_MS);
    }

    //the pill's width at auto for some content, on a hidden copy, so the pill itself (and a running transition) is untouched
    private measureScorePillWidth(valueText: string, previewText: string | null): number{
        const copy = this.scorePill.cloneNode(true) as HTMLSpanElement;
        copy.removeAttribute('id');
        copy.style.cssText = 'width: auto; visibility: hidden; transition: none;';
        copy.querySelector('.reef-score-value').textContent = valueText;
        copy.querySelector('.reef-score-preview-part').textContent = previewText ?? '';
        this.scorePill.parentElement.appendChild(copy);
        const width = parseFloat(getComputedStyle(copy).width);
        copy.remove();
        return width;
    }

    //the durations live in Game.scss ($score-pill-resize-duration, $score-pill-collapse-duration, $score-pill-fade-duration), handed to the pill as custom properties
    private getScorePillDurationMs(propertyName: string): number{
        const value = getComputedStyle(this.scorePill).getPropertyValue(propertyName).trim();
        return parseFloat(value) * (value.endsWith('ms') ? 1 : 1000) || 0;
    }

    private isScorePillAnimated(): boolean{ return this.game.bga.gameui.bgaAnimationsActive() && !window.matchMedia('(prefers-reduced-motion: reduce)').matches; }

    private createCoralCounterContainer(){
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

    public displayCoralIcons(){
        const coralCounts = this.scoringData.coralCounts;
        this.CoralCounterContainer.querySelector('[data-coral-color="pink"] .coral-counter-text').textContent = coralCounts.pinkCount.toString();
        this.CoralCounterContainer.querySelector('[data-coral-color="green"] .coral-counter-text').textContent = coralCounts.greenCount.toString();
        this.CoralCounterContainer.querySelector('[data-coral-color="yellow"] .coral-counter-text').textContent = coralCounts.yellowCount.toString();
    }

    public getPlayerID(): number { return this.playerID; }
    public getPlayerName(): string { return this.playerName; }
    public getPlayerColor(): string { return this.playerColor; }
    public getHand(): HandHandler { return this.hand; }
    public getAnchorCount(): number { return this.scoringData.anchorCount; }
}