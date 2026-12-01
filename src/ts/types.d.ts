declare function bga_format(translated: string, replacements: Record<string, string | ((t: string) => string)>): string;

interface FuguPlayer extends Player {
    player_no: number;
    player_game_ended: boolean;
    scoring_data: SoloPlayerScore;
}

interface FuguGamedatas extends Gamedatas<FuguPlayer> {
    // Add here variables you set up in getAllDatas
    cardsInCenter: CardInCenter[];
    cardsInHands: Record<number, CardInHand[]>;
    endGameScoring: EndGameScoreData;
    deckLength: number;
    pref_names: GamePrefs;
    discardedCards: CardInDiscard[];
    anchoredCards: CardInDiscard[];
}

interface LogRowData { //this is used to return strings containing log-class-tag divs
    log_html: string;
    log_class: string;
}

interface CardBase {
    card_id: number;
}

interface CardInDiscard extends CardBase {
    suit: string;
    rank: number;
}

interface CardInCenter extends CardBase {
    zone: 'center';
    location_in_center: number;
    suit: string;
    rank: number;
}

interface CardInHand extends CardBase {
    zone: 'hand';
    location_in_hand: number;
    state_in_hand: CardStateInHand;
    suit: null;
    rank: null;
}

interface CardSwapData{
    player_id: number;
    handCardLocation: number;
    cardInHand: CardInHand;
    cardInCenter: CardInCenter;
    newStateInHand: CardStateInHand;
}

interface CoralCounts{
    pinkCount: number;
    greenCount: number;
    yellowCount: number;
}

interface GamePrefs{
    bubble_amount: number;
    show_anchored_cards: number;
    players_display: number;
}

interface PlayerScore{
    anchor: number;
    bannerfish: number;
    corals: number;
    coralCounts: CoralCounts;
    octopus: number;
    pufferfish: number;
    anchorCount: number;
    totalScore: number;
}

interface SoloPlayerScore extends PlayerScore{
    soloDifficultyPenalty: number;
}

type CardStateInHand = 'facedown' | 'number' | 'anchor';

interface soloCenterCardReplacement{
    discardedCardData: CardInCenter;
    newCenterCardData: CardInCenter;
}

interface EndGameScoreData {
    winner_ids: number[];
    player_scores: { [player_id: number]: SoloPlayerScore };
}

/*
 * Describe here the types for your state args
 */
interface PlayerTurnArgs {
    playableCardsIds: number[];
    centerCardsPlaceability: { [card_id: number]: boolean };
    _private?: { //the active player only
        swapScores: { [card_id: number]: { [location_in_hand: number]: number } }; //my total score after each possible swap (the score pill's preview)
    };
}
   
/*
 * Describe here the types for your notif args
 */