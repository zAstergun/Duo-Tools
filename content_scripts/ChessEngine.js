// ChessEngine.js — Engine de xadrez completa para Duo Tools
// Busca Alfa-Beta com Iterative Deepening, Quiescence Search, MVV-LVA, Killer Moves,
// Tabelas Posicionais (Middlegame/Endgame), Transposition Table e Livro de Aberturas.

const EMPTY = 0;
const WP = 1, WN = 2, WB = 3, WR = 4, WQ = 5, WK = 6;
const BP = -1, BN = -2, BB = -3, BR = -4, BQ = -5, BK = -6;

const PIECE_VALUES = [0, 100, 320, 330, 500, 900, 20000];
const MATE_SCORE = 100000;
const INF = 200000;

// Tabelas posicionais (perspectiva das brancas, row 0 = rank 8, row 7 = rank 1)
const PST_PAWN_MG = [
     0,  0,  0,  0,  0,  0,  0,  0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
     5,  5, 10, 27, 27, 10,  5,  5,
     0,  0,  0, 24, 24,  0,  0,  0,
     5, -5,-10,  0,  0,-10, -5,  5,
     5, 10, 10,-22,-22, 10, 10,  5,
     0,  0,  0,  0,  0,  0,  0,  0
];

const PST_PAWN_EG = [
     0,  0,  0,  0,  0,  0,  0,  0,
    80, 80, 80, 80, 80, 80, 80, 80,
    50, 50, 50, 50, 50, 50, 50, 50,
    30, 30, 30, 30, 30, 30, 30, 30,
    15, 15, 15, 20, 20, 15, 15, 15,
     5,  5,  5,  5,  5,  5,  5,  5,
     0,  0,  0,  0,  0,  0,  0,  0,
     0,  0,  0,  0,  0,  0,  0,  0
];

const PST_KNIGHT = [
    -50,-40,-30,-30,-30,-30,-40,-50,
    -40,-20,  0,  0,  0,  0,-20,-40,
    -30,  0, 10, 15, 15, 10,  0,-30,
    -30,  5, 15, 20, 20, 15,  5,-30,
    -30,  0, 15, 20, 20, 15,  0,-30,
    -30,  5, 10, 15, 15, 10,  5,-30,
    -40,-20,  0,  5,  5,  0,-20,-40,
    -50,-40,-30,-30,-30,-30,-40,-50
];

const PST_BISHOP = [
    -20,-10,-10,-10,-10,-10,-10,-20,
    -10,  0,  0,  0,  0,  0,  0,-10,
    -10,  0,  5, 10, 10,  5,  0,-10,
    -10,  5,  5, 10, 10,  5,  5,-10,
    -10,  0, 10, 10, 10, 10,  0,-10,
    -10, 10, 10, 10, 10, 10, 10,-10,
    -10,  5,  0,  0,  0,  0,  5,-10,
    -20,-10,-10,-10,-10,-10,-10,-20
];

const PST_ROOK = [
     0,  0,  0,  0,  0,  0,  0,  0,
     5, 12, 12, 12, 12, 12, 12,  5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
     0,  0,  0,  5,  5,  0,  0,  0
];

const PST_QUEEN = [
    -20,-10,-10, -5, -5,-10,-10,-20,
    -10,  0,  0,  0,  0,  0,  0,-10,
    -10,  0,  5,  5,  5,  5,  0,-10,
     -5,  0,  5,  5,  5,  5,  0, -5,
      0,  0,  5,  5,  5,  5,  0, -5,
    -10,  5,  5,  5,  5,  5,  0,-10,
    -10,  0,  5,  0,  0,  0,  0,-10,
    -20,-10,-10, -5, -5,-10,-10,-20
];

const PST_KING_MG = [
    -30,-40,-40,-50,-50,-40,-40,-30,
    -30,-40,-40,-50,-50,-40,-40,-30,
    -30,-40,-40,-50,-50,-40,-40,-30,
    -30,-40,-40,-50,-50,-40,-40,-30,
    -20,-30,-30,-40,-40,-30,-30,-20,
    -10,-20,-20,-20,-20,-20,-20,-10,
     20, 20,  0,  0,  0,  0, 20, 20,
     20, 30, 10,  0,  0, 10, 30, 20
];

const PST_KING_EG = [
    -50,-40,-30,-20,-20,-30,-40,-50,
    -30,-20,-10,  0,  0,-10,-20,-30,
    -30,-10, 20, 30, 30, 20,-10,-30,
    -30,-10, 30, 40, 40, 30,-10,-30,
    -30,-10, 30, 40, 40, 30,-10,-30,
    -30,-10, 20, 30, 30, 20,-10,-30,
    -30,-30,  0,  0,  0,  0,-30,-30,
    -50,-30,-30,-30,-30,-30,-30,-50
];

const KNIGHT_OFFSETS = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const KING_OFFSETS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];

// Pequeno livro de aberturas para lances iniciais fortes e instantâneos
const OPENING_BOOK = {
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -': ['e2e4', 'd2d4'],
    'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -': ['c7c5', 'e7e5'],
    'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq -': ['d7d5', 'g8f6'],
    'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -': ['g1f3'],
    'rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -': ['g1f3'],
    'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq -': ['f1b5', 'f1c4'],
    'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq -': ['b8c6'],
    'rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR w KQkq -': ['c2c4'],
    'rnbqkb1r/pppppppp/5n2/8/3P4/8/PPP1PPPP/RNBQKBNR w KQkq -': ['c2c4']
};

// Zobrist hashing determinístico para Transposition Table
const ZOBRIST = (() => {
    let seed = 0x12345678;
    const rand32 = () => {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        return seed >>> 0;
    };
    const pieces = Array.from({ length: 13 }, () => {
        const hi = new Uint32Array(64);
        const lo = new Uint32Array(64);
        for (let i = 0; i < 64; i++) {
            hi[i] = rand32();
            lo[i] = rand32();
        }
        return { hi, lo };
    });
    const castlingHi = new Uint32Array(16);
    const castlingLo = new Uint32Array(16);
    for (let i = 0; i < 16; i++) { castlingHi[i] = rand32(); castlingLo[i] = rand32(); }
    const epHi = new Uint32Array(9);
    const epLo = new Uint32Array(9);
    for (let i = 0; i < 9; i++) { epHi[i] = rand32(); epLo[i] = rand32(); }
    const sideHi = rand32();
    const sideLo = rand32();
    return { pieces, castlingHi, castlingLo, epHi, epLo, sideHi, sideLo };
})();

export function sqToAlg(sq) {
    const row = sq >> 3;
    const col = sq & 7;
    return String.fromCharCode(97 + col) + String(8 - row);
}

export function algToSq(alg) {
    if (!alg || alg.length < 2) return -1;
    const col = alg.charCodeAt(0) - 97;
    const rank = parseInt(alg[1], 10);
    if (col < 0 || col > 7 || rank < 1 || rank > 8) return -1;
    return (8 - rank) * 8 + col;
}

// Move compactado em inteiro:
// from (6 bits) | to (6 bits) << 6 | promo (3 bits: 0,2=N,3=B,4=R,5=Q) << 12 | flags (3 bits: 1=EP, 2=CASTLE, 3=DBL_PAWN) << 15
const FLAG_NONE = 0;
const FLAG_EP = 1;
const FLAG_CASTLE = 2;
const FLAG_DBL_PAWN = 3;

function encodeMove(from, to, promo = 0, flags = 0) {
    return (from & 63) | ((to & 63) << 6) | ((promo & 7) << 12) | ((flags & 7) << 15);
}

export function moveToUci(move) {
    const from = move & 63;
    const to = (move >> 6) & 63;
    const promo = (move >> 12) & 7;
    const promoChar = promo === 5 ? 'q' : promo === 4 ? 'r' : promo === 3 ? 'b' : promo === 2 ? 'n' : '';
    return sqToAlg(from) + sqToAlg(to) + promoChar;
}

export class ChessBoard {
    constructor(fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1') {
        this.board = new Int8Array(64);
        this.turn = 1; // 1 = white, -1 = black
        this.castling = 0;
        this.ep = -1;
        this.halfMove = 0;
        this.fullMove = 1;
        this.kingSq = { '1': -1, '-1': -1 };
        this.undoStack = [];
        this.loadFen(fen);
    }

    loadFen(fen) {
        this.board.fill(0);
        const parts = (fen || '').trim().split(/\s+/);
        const rows = (parts[0] || '8/8/8/8/8/8/8/8').split('/');
        const map = { P: WP, N: WN, B: WB, R: WR, Q: WQ, K: WK, p: BP, n: BN, b: BB, r: BR, q: BQ, k: BK };
        for (let r = 0; r < 8 && r < rows.length; r++) {
            let c = 0;
            for (const ch of rows[r]) {
                if (ch >= '1' && ch <= '8') {
                    c += parseInt(ch, 10);
                } else if (map[ch] !== undefined) {
                    const sq = r * 8 + c;
                    const p = map[ch];
                    this.board[sq] = p;
                    if (p === WK) this.kingSq[1] = sq;
                    else if (p === BK) this.kingSq[-1] = sq;
                    c++;
                }
            }
        }
        this.turn = (parts[1] === 'b') ? -1 : 1;
        this.castling = 0;
        const cStr = parts[2] || '-';
        if (cStr.includes('K')) this.castling |= 1;
        if (cStr.includes('Q')) this.castling |= 2;
        if (cStr.includes('k')) this.castling |= 4;
        if (cStr.includes('q')) this.castling |= 8;
        this.ep = (parts[3] && parts[3] !== '-') ? algToSq(parts[3]) : -1;
        this.halfMove = parseInt(parts[4] || '0', 10) || 0;
        this.fullMove = parseInt(parts[5] || '1', 10) || 1;
        this.undoStack = [];
    }

    getHashKey() {
        let hi = 0, lo = 0;
        for (let sq = 0; sq < 64; sq++) {
            const p = this.board[sq];
            if (p !== 0) {
                const idx = p > 0 ? p : 6 - p; // 1..12
                hi ^= ZOBRIST.pieces[idx].hi[sq];
                lo ^= ZOBRIST.pieces[idx].lo[sq];
            }
        }
        hi ^= ZOBRIST.castlingHi[this.castling];
        lo ^= ZOBRIST.castlingLo[this.castling];
        const epFile = this.ep >= 0 ? (this.ep & 7) : 8;
        hi ^= ZOBRIST.epHi[epFile];
        lo ^= ZOBRIST.epLo[epFile];
        if (this.turn === -1) {
            hi ^= ZOBRIST.sideHi;
            lo ^= ZOBRIST.sideLo;
        }
        return `${hi >>> 0}_${lo >>> 0}`;
    }

    isSquareAttacked(sq, byColor) {
        const r = sq >> 3;
        const c = sq & 7;

        // Ataques de peão
        const pawnDir = byColor === 1 ? 1 : -1; // peão branco ataca de baixo (r+1) para cima
        const pr = r + pawnDir;
        if (pr >= 0 && pr < 8) {
            const attackerPawn = byColor === 1 ? WP : BP;
            if (c > 0 && this.board[pr * 8 + c - 1] === attackerPawn) return true;
            if (c < 7 && this.board[pr * 8 + c + 1] === attackerPawn) return true;
        }

        // Ataques de cavalo
        const attackerKnight = byColor * WN;
        for (let i = 0; i < 8; i++) {
            const nr = r + KNIGHT_OFFSETS[i][0];
            const nc = c + KNIGHT_OFFSETS[i][1];
            if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
                if (this.board[nr * 8 + nc] === attackerKnight) return true;
            }
        }

        // Ataques de rei
        const attackerKing = byColor * WK;
        for (let i = 0; i < 8; i++) {
            const kr = r + KING_OFFSETS[i][0];
            const kc = c + KING_OFFSETS[i][1];
            if (kr >= 0 && kr < 8 && kc >= 0 && kc < 8) {
                if (this.board[kr * 8 + kc] === attackerKing) return true;
            }
        }

        // Diagonais (bispo / dama)
        const attackerBishop = byColor * WB;
        const attackerQueen = byColor * WQ;
        for (let d = 0; d < 4; d++) {
            const dr = BISHOP_DIRS[d][0];
            const dc = BISHOP_DIRS[d][1];
            let nr = r + dr, nc = c + dc;
            while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
                const p = this.board[nr * 8 + nc];
                if (p !== 0) {
                    if (p === attackerBishop || p === attackerQueen) return true;
                    break;
                }
                nr += dr;
                nc += dc;
            }
        }

        // Retas (torre / dama)
        const attackerRook = byColor * WR;
        for (let d = 0; d < 4; d++) {
            const dr = ROOK_DIRS[d][0];
            const dc = ROOK_DIRS[d][1];
            let nr = r + dr, nc = c + dc;
            while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
                const p = this.board[nr * 8 + nc];
                if (p !== 0) {
                    if (p === attackerRook || p === attackerQueen) return true;
                    break;
                }
                nr += dr;
                nc += dc;
            }
        }

        return false;
    }

    inCheck(color = this.turn) {
        const kSq = this.kingSq[color];
        if (kSq < 0) return false;
        return this.isSquareAttacked(kSq, -color);
    }

    generatePseudoMoves(capturesOnly = false) {
        const moves = [];
        const side = this.turn;
        const b = this.board;

        for (let sq = 0; sq < 64; sq++) {
            const p = b[sq];
            if (p === 0 || (p > 0 ? 1 : -1) !== side) continue;
            const absP = p > 0 ? p : -p;
            const r = sq >> 3;
            const c = sq & 7;

            if (absP === WP) {
                const dir = side === 1 ? -1 : 1;
                const startRow = side === 1 ? 6 : 1;
                const promoRow = side === 1 ? 0 : 7;
                const oneAhead = (r + dir) * 8 + c;

                if (r + dir >= 0 && r + dir < 8) {
                    // Avanço simples
                    if (b[oneAhead] === 0) {
                        if (r + dir === promoRow) {
                            moves.push(encodeMove(sq, oneAhead, WQ));
                            if (!capturesOnly) {
                                moves.push(encodeMove(sq, oneAhead, WN));
                                moves.push(encodeMove(sq, oneAhead, WR));
                                moves.push(encodeMove(sq, oneAhead, WB));
                            }
                        } else if (!capturesOnly) {
                            moves.push(encodeMove(sq, oneAhead));
                            if (r === startRow) {
                                const twoAhead = (r + 2 * dir) * 8 + c;
                                if (b[twoAhead] === 0) {
                                    moves.push(encodeMove(sq, twoAhead, 0, FLAG_DBL_PAWN));
                                }
                            }
                        }
                    }

                    // Capturas na diagonal
                    for (const dc of [-1, 1]) {
                        const nc = c + dc;
                        if (nc < 0 || nc > 7) continue;
                        const capSq = (r + dir) * 8 + nc;
                        const target = b[capSq];
                        if (target !== 0 && (target > 0 ? 1 : -1) !== side) {
                            if (r + dir === promoRow) {
                                moves.push(encodeMove(sq, capSq, WQ));
                                if (!capturesOnly) {
                                    moves.push(encodeMove(sq, capSq, WN));
                                    moves.push(encodeMove(sq, capSq, WR));
                                    moves.push(encodeMove(sq, capSq, WB));
                                }
                            } else {
                                moves.push(encodeMove(sq, capSq));
                            }
                        } else if (capSq === this.ep) {
                            moves.push(encodeMove(sq, capSq, 0, FLAG_EP));
                        }
                    }
                }
            } else if (absP === WN) {
                for (let i = 0; i < 8; i++) {
                    const nr = r + KNIGHT_OFFSETS[i][0];
                    const nc = c + KNIGHT_OFFSETS[i][1];
                    if (nr < 0 || nr > 7 || nc < 0 || nc > 7) continue;
                    const to = nr * 8 + nc;
                    const target = b[to];
                    if (target === 0) {
                        if (!capturesOnly) moves.push(encodeMove(sq, to));
                    } else if ((target > 0 ? 1 : -1) !== side) {
                        moves.push(encodeMove(sq, to));
                    }
                }
            } else if (absP === WB || absP === WR || absP === WQ) {
                const dirs = absP === WB ? BISHOP_DIRS : absP === WR ? ROOK_DIRS : [...BISHOP_DIRS, ...ROOK_DIRS];
                for (let d = 0; d < dirs.length; d++) {
                    const dr = dirs[d][0];
                    const dc = dirs[d][1];
                    let nr = r + dr, nc = c + dc;
                    while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
                        const to = nr * 8 + nc;
                        const target = b[to];
                        if (target === 0) {
                            if (!capturesOnly) moves.push(encodeMove(sq, to));
                        } else {
                            if ((target > 0 ? 1 : -1) !== side) {
                                moves.push(encodeMove(sq, to));
                            }
                            break;
                        }
                        nr += dr;
                        nc += dc;
                    }
                }
            } else if (absP === WK) {
                for (let i = 0; i < 8; i++) {
                    const nr = r + KING_OFFSETS[i][0];
                    const nc = c + KING_OFFSETS[i][1];
                    if (nr < 0 || nr > 7 || nc < 0 || nc > 7) continue;
                    const to = nr * 8 + nc;
                    const target = b[to];
                    if (target === 0) {
                        if (!capturesOnly) moves.push(encodeMove(sq, to));
                    } else if ((target > 0 ? 1 : -1) !== side) {
                        moves.push(encodeMove(sq, to));
                    }
                }

                // Roque
                if (!capturesOnly && !this.isSquareAttacked(sq, -side)) {
                    if (side === 1 && sq === 60) {
                        if ((this.castling & 1) && b[61] === 0 && b[62] === 0 && b[63] === WR &&
                            !this.isSquareAttacked(61, -1) && !this.isSquareAttacked(62, -1)) {
                            moves.push(encodeMove(60, 62, 0, FLAG_CASTLE));
                        }
                        if ((this.castling & 2) && b[59] === 0 && b[58] === 0 && b[57] === 0 && b[56] === WR &&
                            !this.isSquareAttacked(59, -1) && !this.isSquareAttacked(58, -1)) {
                            moves.push(encodeMove(60, 58, 0, FLAG_CASTLE));
                        }
                    } else if (side === -1 && sq === 4) {
                        if ((this.castling & 4) && b[5] === 0 && b[6] === 0 && b[7] === BR &&
                            !this.isSquareAttacked(5, 1) && !this.isSquareAttacked(6, 1)) {
                            moves.push(encodeMove(4, 6, 0, FLAG_CASTLE));
                        }
                        if ((this.castling & 8) && b[3] === 0 && b[2] === 0 && b[1] === 0 && b[0] === BR &&
                            !this.isSquareAttacked(3, 1) && !this.isSquareAttacked(2, 1)) {
                            moves.push(encodeMove(4, 2, 0, FLAG_CASTLE));
                        }
                    }
                }
            }
        }

        return moves;
    }

    makeMove(move) {
        const from = move & 63;
        const to = (move >> 6) & 63;
        const promo = (move >> 12) & 7;
        const flags = (move >> 15) & 7;

        const b = this.board;
        const piece = b[from];
        const captured = b[to];
        const side = this.turn;

        this.undoStack.push({
            move,
            piece,
            captured,
            castling: this.castling,
            ep: this.ep,
            halfMove: this.halfMove,
            fullMove: this.fullMove,
            wk: this.kingSq[1],
            bk: this.kingSq[-1]
        });

        b[from] = 0;
        b[to] = promo ? (side * promo) : piece;

        if (piece === WK) this.kingSq[1] = to;
        else if (piece === BK) this.kingSq[-1] = to;

        if (flags === FLAG_EP) {
            const epCapSq = to + (side === 1 ? 8 : -8);
            b[epCapSq] = 0;
        } else if (flags === FLAG_CASTLE) {
            if (to === 62) { b[63] = 0; b[61] = WR; }
            else if (to === 58) { b[56] = 0; b[59] = WR; }
            else if (to === 6) { b[7] = 0; b[5] = BR; }
            else if (to === 2) { b[0] = 0; b[3] = BR; }
        }

        // Atualiza direitos de roque
        if (piece === WK) this.castling &= ~3;
        else if (piece === BK) this.castling &= ~12;
        if (from === 63 || to === 63) this.castling &= ~1;
        if (from === 56 || to === 56) this.castling &= ~2;
        if (from === 7 || to === 7) this.castling &= ~4;
        if (from === 0 || to === 0) this.castling &= ~8;

        this.ep = (flags === FLAG_DBL_PAWN) ? ((from + to) >> 1) : -1;

        if ((piece === WP || piece === BP) || captured !== 0 || flags === FLAG_EP) {
            this.halfMove = 0;
        } else {
            this.halfMove++;
        }
        if (side === -1) this.fullMove++;
        this.turn = -side;

        // Verifica se deixou o próprio rei em xeque
        if (this.inCheck(side)) {
            this.unmakeMove();
            return false;
        }
        return true;
    }

    unmakeMove() {
        const u = this.undoStack.pop();
        if (!u) return;
        const from = u.move & 63;
        const to = (u.move >> 6) & 63;
        const flags = (u.move >> 15) & 7;
        const b = this.board;

        this.turn = -this.turn;
        this.castling = u.castling;
        this.ep = u.ep;
        this.halfMove = u.halfMove;
        this.fullMove = u.fullMove;
        this.kingSq[1] = u.wk;
        this.kingSq[-1] = u.bk;

        b[from] = u.piece;
        b[to] = u.captured;

        if (flags === FLAG_EP) {
            const epCapSq = to + (this.turn === 1 ? 8 : -8);
            b[epCapSq] = -this.turn * WP;
        } else if (flags === FLAG_CASTLE) {
            if (to === 62) { b[61] = 0; b[63] = WR; }
            else if (to === 58) { b[59] = 0; b[56] = WR; }
            else if (to === 6) { b[5] = 0; b[7] = BR; }
            else if (to === 2) { b[3] = 0; b[0] = BR; }
        }
    }

    generateLegalMoves(capturesOnly = false) {
        const pseudo = this.generatePseudoMoves(capturesOnly);
        const legal = [];
        for (let i = 0; i < pseudo.length; i++) {
            if (this.makeMove(pseudo[i])) {
                this.unmakeMove();
                legal.push(pseudo[i]);
            }
        }
        return legal;
    }

    evaluate() {
        const b = this.board;
        let mgScore = 0;
        let egScore = 0;
        let phase = 0;
        let whiteBishops = 0;
        let blackBishops = 0;

        for (let sq = 0; sq < 64; sq++) {
            const p = b[sq];
            if (p === 0) continue;
            const isWhite = p > 0;
            const absP = isWhite ? p : -p;
            const pstIdx = isWhite ? sq : ((7 - (sq >> 3)) * 8 + (sq & 7));
            const val = PIECE_VALUES[absP];

            let mgPst = 0;
            let egPst = 0;
            if (absP === WP) {
                mgPst = PST_PAWN_MG[pstIdx];
                egPst = PST_PAWN_EG[pstIdx];
            } else if (absP === WN) {
                mgPst = egPst = PST_KNIGHT[pstIdx];
                phase += 1;
            } else if (absP === WB) {
                mgPst = egPst = PST_BISHOP[pstIdx];
                phase += 1;
                if (isWhite) whiteBishops++; else blackBishops++;
            } else if (absP === WR) {
                mgPst = egPst = PST_ROOK[pstIdx];
                phase += 2;
            } else if (absP === WQ) {
                mgPst = egPst = PST_QUEEN[pstIdx];
                phase += 4;
            } else if (absP === WK) {
                mgPst = PST_KING_MG[pstIdx];
                egPst = PST_KING_EG[pstIdx];
            }

            if (isWhite) {
                mgScore += val + mgPst;
                egScore += val + egPst;
            } else {
                mgScore -= val + mgPst;
                egScore -= val + egPst;
            }
        }

        if (whiteBishops >= 2) { mgScore += 30; egScore += 40; }
        if (blackBishops >= 2) { mgScore -= 30; egScore -= 40; }

        if (phase > 24) phase = 24;
        const score = ((mgScore * phase) + (egScore * (24 - phase))) / 24;
        return Math.round(score * this.turn);
    }
}

export class ChessSearch {
    constructor() {
        this.tt = new Map();
        this.killers = Array.from({ length: 64 }, () => [0, 0]);
        this.history = new Int32Array(64 * 64);
        this.nodes = 0;
        this.deadline = 0;
        this.aborted = false;
    }

    scoreMove(board, move, ply, ttMove) {
        if (move === ttMove) return 1000000;
        const from = move & 63;
        const to = (move >> 6) & 63;
        const promo = (move >> 12) & 7;
        const flags = (move >> 15) & 7;
        const captured = board.board[to];

        let score = 0;
        if (captured !== 0 || flags === FLAG_EP) {
            const victim = flags === FLAG_EP ? WP : Math.abs(captured);
            const attacker = Math.abs(board.board[from]);
            score += 100000 + PIECE_VALUES[victim] * 10 - PIECE_VALUES[attacker];
        }
        if (promo) {
            score += 90000 + PIECE_VALUES[promo];
        }
        if (score === 0) {
            if (move === this.killers[ply]?.[0]) return 80000;
            if (move === this.killers[ply]?.[1]) return 70000;
            score += this.history[from * 64 + to];
        }
        return score;
    }

    orderMoves(board, moves, ply, ttMove) {
        if (moves.length <= 1) return moves;
        const scored = new Array(moves.length);
        for (let i = 0; i < moves.length; i++) {
            scored[i] = { m: moves[i], s: this.scoreMove(board, moves[i], ply, ttMove) };
        }
        scored.sort((a, b) => b.s - a.s);
        for (let i = 0; i < moves.length; i++) moves[i] = scored[i].m;
        return moves;
    }

    quiescence(board, alpha, beta, qPly) {
        this.nodes++;
        if ((this.nodes & 2047) === 0 && performance.now() >= this.deadline) {
            this.aborted = true;
            return 0;
        }
        const standPat = board.evaluate();
        if (standPat >= beta) return beta;
        if (alpha < standPat) alpha = standPat;
        if (qPly >= 5) return alpha;

        const captures = board.generatePseudoMoves(true);
        this.orderMoves(board, captures, 60, 0);

        for (let i = 0; i < captures.length; i++) {
            const m = captures[i];
            if (!board.makeMove(m)) continue;
            const score = -this.quiescence(board, -beta, -alpha, qPly + 1);
            board.unmakeMove();
            if (this.aborted) return 0;
            if (score >= beta) return beta;
            if (score > alpha) alpha = score;
        }
        return alpha;
    }

    alphaBeta(board, depth, alpha, beta, ply) {
        this.nodes++;
        if ((this.nodes & 2047) === 0 && performance.now() >= this.deadline) {
            this.aborted = true;
            return 0;
        }

        if (board.halfMove >= 100) return 0;

        const hashKey = board.getHashKey();
        const ttEntry = this.tt.get(hashKey);
        let ttMove = 0;
        if (ttEntry) {
            ttMove = ttEntry.move;
            if (ttEntry.depth >= depth && ply > 0) {
                if (ttEntry.flag === 0) return ttEntry.score;
                if (ttEntry.flag === 1 && ttEntry.score >= beta) return ttEntry.score;
                if (ttEntry.flag === 2 && ttEntry.score <= alpha) return ttEntry.score;
            }
        }

        const inChk = board.inCheck();
        if (inChk && depth < 6) depth++; // check extension leve

        if (depth <= 0) {
            return this.quiescence(board, alpha, beta, 0);
        }

        const pseudo = board.generatePseudoMoves(false);
        this.orderMoves(board, pseudo, ply, ttMove);

        let legalCount = 0;
        let bestMove = 0;
        let bestScore = -INF;
        let flag = 2; // UPPERBOUND

        for (let i = 0; i < pseudo.length; i++) {
            const m = pseudo[i];
            if (!board.makeMove(m)) continue;
            legalCount++;

            let score;
            if (legalCount === 1) {
                score = -this.alphaBeta(board, depth - 1, -beta, -alpha, ply + 1);
            } else {
                // Late Move Reduction leve para lances silenciosos
                const isCapture = board.board[(m >> 6) & 63] !== 0 || ((m >> 15) & 7) === FLAG_EP;
                const isPromo = ((m >> 12) & 7) !== 0;
                let reduction = 0;
                if (depth >= 3 && legalCount >= 4 && !inChk && !isCapture && !isPromo) {
                    reduction = 1;
                }
                score = -this.alphaBeta(board, depth - 1 - reduction, -alpha - 1, -alpha, ply + 1);
                if (score > alpha && (score < beta || reduction > 0)) {
                    score = -this.alphaBeta(board, depth - 1, -beta, -alpha, ply + 1);
                }
            }

            board.unmakeMove();
            if (this.aborted) return 0;

            if (score > bestScore) {
                bestScore = score;
                bestMove = m;
            }
            if (score > alpha) {
                alpha = score;
                flag = 0; // EXACT
            }
            if (alpha >= beta) {
                flag = 1; // LOWERBOUND
                const to = (m >> 6) & 63;
                const from = m & 63;
                if (board.board[to] === 0) {
                    if (this.killers[ply][0] !== m) {
                        this.killers[ply][1] = this.killers[ply][0];
                        this.killers[ply][0] = m;
                    }
                    this.history[from * 64 + to] += depth * depth;
                }
                break;
            }
        }

        if (legalCount === 0) {
            return inChk ? (-MATE_SCORE + ply) : 0;
        }

        if (this.tt.size > 60000) this.tt.clear();
        this.tt.set(hashKey, { depth, score: bestScore, flag, move: bestMove });
        return bestScore;
    }

    findBestMove(fen, { maxDepth = 4, timeLimitMs = 600 } = {}) {
        const board = new ChessBoard(fen);
        const legalMoves = board.generateLegalMoves();
        if (legalMoves.length === 0) return null;
        if (legalMoves.length === 1) {
            return { move: legalMoves[0], uci: moveToUci(legalMoves[0]), score: 0, depth: 1 };
        }

        // Consulta livro de aberturas pelos 4 primeiros campos do FEN
        const shortFen = (fen || '').trim().split(/\s+/).slice(0, 4).join(' ');
        const bookMoves = OPENING_BOOK[shortFen];
        if (bookMoves && bookMoves.length > 0) {
            const pick = bookMoves[Math.floor(Math.random() * bookMoves.length)];
            const found = legalMoves.find(m => moveToUci(m) === pick);
            if (found) {
                return { move: found, uci: pick, score: 25, depth: 0, fromBook: true };
            }
        }

        this.nodes = 0;
        this.aborted = false;
        this.deadline = performance.now() + timeLimitMs;

        let bestMove = legalMoves[0];
        let bestScore = 0;
        let completedDepth = 0;

        for (let d = 1; d <= maxDepth; d++) {
            let iterBestMove = bestMove;
            let iterBestScore = -INF;
            const ttEntry = this.tt.get(board.getHashKey());
            const ttMove = ttEntry ? ttEntry.move : bestMove;
            const ordered = this.orderMoves(board, legalMoves.slice(), 0, ttMove);

            let alpha = -INF;
            const beta = INF;

            for (let i = 0; i < ordered.length; i++) {
                const m = ordered[i];
                if (!board.makeMove(m)) continue;
                const score = -this.alphaBeta(board, d - 1, -beta, -alpha, 1);
                board.unmakeMove();

                if (this.aborted) break;

                if (score > iterBestScore) {
                    iterBestScore = score;
                    iterBestMove = m;
                }
                if (score > alpha) alpha = score;
            }

            if (this.aborted) break;

            bestMove = iterBestMove;
            bestScore = iterBestScore;
            completedDepth = d;

            // Para antes se encontrou mate forçado
            if (Math.abs(bestScore) >= MATE_SCORE - 50) break;
        }

        return {
            move: bestMove,
            uci: moveToUci(bestMove),
            score: bestScore,
            depth: completedDepth
        };
    }
}

export function findBestChessMove(fen, options = {}) {
    const search = new ChessSearch();
    return search.findBestMove(fen, options);
}
