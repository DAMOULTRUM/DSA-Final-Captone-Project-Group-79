class Node {
  constructor(value) {
    this.value = value;
    this.next = null;
  }
}

export class Queue {
  #head = null;
  #tail = null;
  #size = 0;

  enqueue(value) {
    const node = new Node(value);

    if (this.#tail) {
      this.#tail.next = node;
    } else {
      this.#head = node;
    }

    this.#tail = node;
    this.#size += 1;
    return this.#size;
  }

  dequeue() {
    if (!this.#head) {
      return undefined;
    }

    const value = this.#head.value;
    this.#head = this.#head.next;
    this.#size -= 1;

    if (!this.#head) {
      this.#tail = null;
    }

    return value;
  }

  peek() {
    return this.#head ? this.#head.value : undefined;
  }

  get size() {
    return this.#size;
  }
}
