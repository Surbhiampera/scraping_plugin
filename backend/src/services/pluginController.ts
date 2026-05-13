import type { Request, Response } from 'express'
import { listAvailablePlugins } from '../core/plugin'

export const PluginController = {
  async list(_req: Request, res: Response) {
    const items = await listAvailablePlugins()
    res.json({ items })
  }
}
