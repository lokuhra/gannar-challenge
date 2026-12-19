import { HttpStatus } from '@nestjs/common';
import type { Balance, CreateDemoPlayersRequest, DemoBet, DemoPlayer } from 'contracts';
import { ApiException } from '../http/api-exception';
import type { DemoRepository } from './demo.repository';

const unknownPlayer = (): ApiException =>
  new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Unknown demo player');

/** Demo players, their wallets and bets, answering with contract errors. */
export class DemoService {
  constructor(private readonly players: DemoRepository) {}

  listPlayers(): Promise<DemoPlayer[]> {
    return this.players.listPlayers();
  }

  createPlayers(players: CreateDemoPlayersRequest['players']): Promise<DemoPlayer[]> {
    return this.players.createPlayers(players);
  }

  /** The player's balance, or 404 NOT_FOUND. */
  async wallet(playerId: string): Promise<Balance> {
    const wallet = await this.players.findWallet(playerId);
    if (wallet === null) throw unknownPlayer();
    return wallet;
  }

  /** Latest bets of one player; never lists another player's. 404 NOT_FOUND when unknown. */
  async bets(playerId: string, limit: number): Promise<DemoBet[]> {
    const bets = await this.players.listBets(playerId, limit);
    if (bets === null) throw unknownPlayer();
    return bets;
  }

  /** A bet of the player, or 404 NOT_FOUND (also when it belongs to someone else). */
  async bet(playerId: string, reserveId: string): Promise<DemoBet> {
    const bet = await this.players.findBet(playerId, reserveId);
    if (bet === null) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Unknown bet');
    return bet;
  }

  isPrefixtureBet(reserveId: string): Promise<boolean> {
    return this.players.isPrefixtureBet(reserveId);
  }

  isPreliveBet(reserveId: string): Promise<boolean> {
    return this.players.isPreliveBet(reserveId);
  }

  isLegacyBet(reserveId: string): Promise<boolean> {
    return this.players.isLegacyBet(reserveId);
  }
}
