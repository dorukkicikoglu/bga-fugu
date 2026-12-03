import { Game } from "./Game";

//on Safari mobile, BGA's dijit tooltips sometimes never show on a tap, so there every tooltip becomes a section of one panel at the bottom
//of the play area instead (always shown: the player scrolls down to read it). Chrome, Firefox and Edge on iOS say CriOS / FxiOS / EdgiOS,
//not "chrome", so they match too: same WebKit underneath
const SAFARI_USER_AGENT_REGEX = /^((?!chrome|android).)*safari/i;
const BOTTOM_PANEL_ID = 'bottom-tooltips-panel';
const CARD_TOOLTIP_DELAY_MS = 400;
const REEF_PLAYER_TOOLTIP_DELAY_MS = 400;

//what the bottom panel shows in place of a tooltip. undefined (the default): the tooltip's own content, in a section keyed by its node id
//or class. a key shared by several tooltips gives them one section, shown while any of them is registered. null: nothing
export type BottomTooltipSection = { key: string; html: string } | null;

type BottomSection = { element: HTMLDivElement; html: string | null; owners: Set<string> };

export class TooltipHandler{
    private readonly usesBottomPanel: boolean; //decided once: a tooltip registered with dijit must be removed from dijit, and a section from the panel
    private bottomPanel: HTMLDivElement | null = null;
    private bottomSections = new Map<string, BottomSection>(); //section key → its element, content and the tooltips it stands for
    private ownerSectionKeys = new Map<string, string>(); //tooltip owner (a node id, or "." + a class) → its section key

    constructor(private game: Game) {
        this.usesBottomPanel = this.game.isMobile() && SAFARI_USER_AGENT_REGEX.test(navigator.userAgent);
        this.addTooltipToCards();
        this.addTooltipToReefPlayers();
	}

    //every Fugu tooltip goes through these, so one added during the game (a new card icon, a state's indicator) follows the same mode.
    //same arguments as BGA's, plus bottom (see BottomTooltipSection); delay is passed on as given, so BGA's default stays its own
    public addTooltip(nodeId: string, helpText: string, actionText: string = '', delay?: number, bottom?: BottomTooltipSection){
        if(!this.usesBottomPanel){
            this.game.bga.gameui.addTooltip(nodeId, helpText, actionText, delay);
            return;
        }
        this.setBottomSection(nodeId, bottom !== undefined ? bottom : { key: nodeId, html: this.getTextTooltipHTML(helpText, actionText) });
    }

    public addTooltipHtml(nodeId: string, html: string, delay?: number, bottom?: BottomTooltipSection){
        if(!this.usesBottomPanel){
            this.game.bga.gameui.addTooltipHtml(nodeId, html, delay);
            return;
        }
        this.setBottomSection(nodeId, bottom !== undefined ? bottom : { key: nodeId, html });
    }

    //BGA attaches a class tooltip to the elements of that class present now: call again after creating more
    public addTooltipToClass(cssClass: string, helpText: string, actionText: string = '', delay?: number, bottom?: BottomTooltipSection){
        if(!this.usesBottomPanel){
            this.game.bga.gameui.addTooltipToClass(cssClass, helpText, actionText, delay);
            return;
        }
        this.setBottomSection('.' + cssClass, bottom !== undefined ? bottom : { key: '.' + cssClass, html: this.getTextTooltipHTML(helpText, actionText) });
    }

    public addTooltipHtmlToClass(cssClass: string, html: string, delay?: number, bottom?: BottomTooltipSection){
        if(!this.usesBottomPanel){
            this.game.bga.gameui.addTooltipHtmlToClass(cssClass, html, delay);
            return;
        }
        this.setBottomSection('.' + cssClass, bottom !== undefined ? bottom : { key: '.' + cssClass, html });
    }

    public removeTooltip(nodeId: string){
        if(!this.usesBottomPanel){
            this.game.bga.gameui.removeTooltip(nodeId);
            return;
        }
        this.releaseBottomSection(nodeId);
    }

	public addTooltipToCards(){
        const tooltipHTML = this.getTooltipHTML();
        this.addTooltipHtmlToClass('a-card', tooltipHTML, CARD_TOOLTIP_DELAY_MS, { key: 'card-reference', html: tooltipHTML });
    }

    //the Reef title's avatar or name: the full title ("<name>'s Reef" or "Your Reef"), since the avatar has none. nothing in the bottom panel:
    //a tap on the title already switches every reef to names, which is what the tooltip tells
    private addTooltipToReefPlayers(){
        for(const player_id in this.game.players){
            const titleText = document.querySelector(`#reef-player-${player_id} .my-hand-title-text`)?.textContent || this.game.players[player_id].getPlayerName();
            this.addTooltip('reef-player-' + player_id, titleText, '', REEF_PLAYER_TOOLTIP_DELAY_MS, null);
        }
    }

    private getTooltipHTML(): string {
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
    private getTextTooltipHTML(helpText: string, actionText: string): string {
        let html = '';
        if(helpText)
            html += `<div class="bottom-tooltip-text">${helpText}</div>`;
        if(actionText)
            html += `<div class="bottom-tooltip-text bottom-tooltip-action">${actionText}</div>`;
        return html;
    }

    //registering an owner again replaces its section, as BGA replaces a node's tooltip: an unchanged section is left alone
    private setBottomSection(owner: string, section: BottomTooltipSection){
        const previousKey = this.ownerSectionKeys.get(owner);
        if(previousKey !== undefined && previousKey !== section?.key)
            this.releaseBottomSection(owner);

        if(!section)
            return;

        let bottomSection = this.bottomSections.get(section.key);
        if(!bottomSection){
            const element = document.createElement('div');
            element.className = 'bottom-tooltip-section';
            element.setAttribute('data-tooltip-key', section.key);
            this.getBottomPanel().appendChild(element);
            bottomSection = { element, html: null, owners: new Set() };
            this.bottomSections.set(section.key, bottomSection);
        }

        if(bottomSection.html !== section.html){
            bottomSection.element.innerHTML = section.html;
            bottomSection.html = section.html;
        }

        bottomSection.owners.add(owner);
        this.ownerSectionKeys.set(owner, section.key);
    }

    private releaseBottomSection(owner: string){
        const key = this.ownerSectionKeys.get(owner);
        if(key === undefined)
            return;

        this.ownerSectionKeys.delete(owner);
        const bottomSection = this.bottomSections.get(key);
        if(!bottomSection)
            return;

        bottomSection.owners.delete(owner);
        if(bottomSection.owners.size > 0)
            return;

        bottomSection.element.remove();
        this.bottomSections.delete(key);
        if(this.bottomSections.size === 0){
            this.bottomPanel?.remove();
            this.bottomPanel = null;
        }
    }

    //after everything else in the play area, so the reefs and panels stay where they are
    private getBottomPanel(): HTMLDivElement {
        if(!this.bottomPanel){
            this.bottomPanel = document.createElement('div');
            this.bottomPanel.id = BOTTOM_PANEL_ID;
            document.getElementById('game_play_area').appendChild(this.bottomPanel);
        }
        return this.bottomPanel;
    }
}
