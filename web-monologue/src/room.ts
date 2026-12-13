export class RoomTracker {
  inTrainingRoom = false;
  private trainingTitle = false;
  private partial = "";

  feed(text: string) {
    const lines = (this.partial + text).split(/[\r\n]/);
    this.partial = lines.pop()!.slice(-4096);
    for (const raw of lines) {
      const line = raw.replace(/(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]/g, "");
      // Room descriptions start with an indented title and end with minimap exits.
      const title = /^(?: *\[[\d, ]+\] *)?(?:> *)? *\t{2,} *([\p{L}\p{N}][\p{L}\p{N} ()-]{0,64})$/u.exec(line.trimEnd());
      if (title) {
        this.trainingTitle = title[1] === "체질개선소";
        this.inTrainingRoom = this.trainingTitle;
      } else if (/^[\s.|+@*#xX/\\-]*갈\s*수\s*있는\s*곳은\s/.test(line)) {
        this.inTrainingRoom = this.trainingTitle;
        this.trainingTitle = false;
      }
    }
  }
}
