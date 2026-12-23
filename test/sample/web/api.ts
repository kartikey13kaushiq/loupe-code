import React from 'react';
import { magic } from 'left-pad-pro';
import { gone } from './nowhere';

export interface Repo { save(id: string): Promise<void>; }

export class ApiRepo implements Repo {
  async save(id: string): Promise<void> {
    await fetch('/save?id=' + id);
  }
}

export class Service {
  constructor(private repo: Repo) {}

  async store(ids: string[]) {
    ids.forEach(async (id) => { await this.repo.save(id); });
    if (ids.length == 0) return;
    this.repo.save(ids[0]);
  }
}

export const load = (key: string) => {
  switch (key) {
    case 'a': return 1;
    case 'b':
    default: return JSON.parse(localStorage.getItem(key));
  }
};
