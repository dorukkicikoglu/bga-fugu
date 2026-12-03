import { Game } from "./Game";
import { HandHandler } from "./HandHandler";

export class PlayerHandler{
    private static readonly SCORE_PILL_PART_SHOWN_CLASS = 'reef-score-preview-part-shown'; //the preview part ("→ -12": arrow and previewed number) faded in (Game.scss)
    private static readonly SCORE_PILL_PART_EMPTY_CLASS = 'reef-score-preview-part-empty'; //...and out of the layout with no preview, so its gap goes too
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
    private scorePillCollapse: { valueText: string; removedSpans: HTMLSpanElement[]; timer: ReturnType<typeof setTimeout>; } | null = null; //a collapse running (collapseScorePill)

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
        this.setScorePillContent(String(this.scoringData.totalScore), this.scorePreview === null ? null : String(this.scorePreview));
    }

    //the score pill's only way to change content: "★23", or with a preview "★23 → 30" (previewText "30"). Anchored by its right
    //edge, the pill grows and shrinks to the left.
    //Expand (into a preview, or to a longer one): the width grows first (overflow hidden), then the preview part fades in, so it
    //never shows clipped. A longer preview first fades the shown one out.
    //Collapse (out of a preview): one step over the collapse duration (collapseScorePill).
    //A change during an animation starts from the pill's current width. A real score changing with no preview change, reduced
    //motion and BGA skipping animations (replays, fast-forward) get the final state at once
    private setScorePillContent(valueText: string, previewText: string | null): void{
        const target = valueText + '|' + (previewText ?? '');
        if(target === this.scorePillTarget)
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
        if(collapsing)
            this.setScorePillColorTiming(this.getScorePillDurationMs('--score-pill-collapse-duration'));
        this.scorePill.classList.toggle('score-preview', previewText !== null); //the border and padding swap keeps the size

        if(!animated){
            this.scorePill.style.transition = 'none'; //the colors too (the class change above): reduced motion and skipped animations get the final state at once
            this.writeScorePillContent(valueText, previewText);
            previewPart.classList.toggle(PlayerHandler.SCORE_PILL_PART_SHOWN_CLASS, previewText !== null);
            this.scorePill.style.width = '';
            this.setScorePillColorTiming(null);
            void this.scorePill.offsetWidth; //the final state, committed without a transition
            this.scorePill.style.transition = '';
            return;
        }

        if(collapsing && partVisible){
            this.collapseScorePill(animationID, valueText);
            return;
        }

        const mustFadeOutFirst = partVisible && previewText !== null && this.measureScorePillWidth(valueText, previewText) > parseFloat(getComputedStyle(this.scorePill).width);
        if(!mustFadeOutFirst){
            this.resizeScorePill(animationID, valueText, previewText); //also a collapse cut short mid-expand: the preview part isn't showing yet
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
            if(animationID !== this.scorePillAnimationID)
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
    private collapseScorePill(animationID: number, valueText: string): void{
        const { valueSpan, previewPart, arrowSpan, previewValueSpan } = this.getScorePillParts();
        const keepPreviewValue = valueText !== valueSpan.textContent && valueText === previewValueSpan.textContent;
        if(!keepPreviewValue)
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
                if(animationID === this.scorePillAnimationID)
                    this.finishScorePillCollapse(false);
            }, durationMs + PlayerHandler.SCORE_PILL_SETTLE_MARGIN_MS),
        };
    }

    //the collapse's end: the pill's usual content for the score (the same layout as the collapsed one, so nothing moves) and
    //no inline styles. Cut short by a new change (interrupted), the pill keeps the width it had reached, which the next step
    //starts from
    private finishScorePillCollapse(interrupted: boolean): void{
        if(!this.scorePillCollapse)
            return;
        const { valueText, removedSpans, timer } = this.scorePillCollapse;
        this.scorePillCollapse = null;
        clearTimeout(timer);

        const reachedWidth = getComputedStyle(this.scorePill).width;
        this.writeScorePillContent(valueText, null);
        for(const span of removedSpans)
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
    private setScorePillColorTiming(durationMs: number | null): void{
        if(durationMs === null){
            this.scorePill.style.removeProperty('--score-pill-color-duration');
            this.scorePill.style.removeProperty('--score-pill-color-easing');
            return;
        }
        this.scorePill.style.setProperty('--score-pill-color-duration', durationMs + 'ms');
        this.scorePill.style.setProperty('--score-pill-color-easing', 'ease-out');
    }

    private writeScorePillContent(valueText: string, previewText: string | null): void{
        const { valueSpan, previewPart, previewValueSpan } = this.getScorePillParts();
        valueSpan.textContent = valueText;
        previewValueSpan.textContent = previewText ?? '';
        previewPart.classList.toggle(PlayerHandler.SCORE_PILL_PART_EMPTY_CLASS, previewText === null); //the arrow (an svg) stays in it for good
    }

    //the pill's width at auto for some content, on a hidden copy, so the pill itself (and a running transition) is untouched
    private measureScorePillWidth(valueText: string, previewText: string | null): number{
        const copy = this.scorePill.cloneNode(true) as HTMLSpanElement;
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
    private getScorePillDurationMs(propertyName: string): number{
        const value = getComputedStyle(this.scorePill).getPropertyValue(propertyName).trim();
        return parseFloat(value) * (value.endsWith('ms') ? 1 : 1000) || 0;
    }

    private getScorePillParts(){
        return {
            valueSpan: this.scorePill.querySelector('.reef-score-value') as HTMLSpanElement,
            previewPart: this.scorePill.querySelector('.reef-score-preview-part') as HTMLSpanElement,
            arrowSpan: this.scorePill.querySelector('.reef-score-arrow') as HTMLSpanElement,
            previewValueSpan: this.scorePill.querySelector('.reef-score-preview-value') as HTMLSpanElement,
        };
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