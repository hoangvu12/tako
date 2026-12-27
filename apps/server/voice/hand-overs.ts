export class HandOvers {
  private newsUsedAt = -1;
  private oneMore = true;
  private typed = false;

  typedInChat(): void {
    this.typed = true;
  }

  usedUp(now: number): void {
    this.newsUsedAt = now;
    this.oneMore = true;
    this.typed = false;
  }

  hasNews(heard: boolean): boolean {
    return heard || this.typed;
  }

  mayStart({ calledAt, now, heard }: { calledAt: number; now: number; heard: boolean }): boolean {
    if (this.hasNews(heard)) {
      this.usedUp(now);
      return true;
    }
    if (calledAt <= this.newsUsedAt) return true;
    const may = this.oneMore;
    this.oneMore = false;
    return may;
  }
}
