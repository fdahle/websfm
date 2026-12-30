// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { msg } from '../core/i18n/msg.js'

// What a drag of files over the window will import, as the drop overlay says it
// ("Drop 212 photos", "Drop a video", "Drop 3 files"). `items` is the drag's
// DataTransferItemList as an array of { kind, type }: browsers give the kind and the
// MIME type while the drag is still over the page, not the names. A folder comes as
// one item with no type, and a browser that tells nothing (an empty list) gets the
// general hint. Pure, so the wording is tested.
export function dropSummary(items = []) {
  const files = items.filter((it) => it.kind === 'file')
  if (!files.length) return msg('sidebar.dropHint')
  const photos = files.filter((f) => f.type.startsWith('image/')).length
  const videos = files.filter((f) => f.type.startsWith('video/')).length
  const other = files.length - photos - videos
  if (photos && !videos && !other) return msg('sidebar.drop.photos', { n: photos })
  if (videos && !photos && !other) return msg('sidebar.drop.videos', { n: videos })
  if (photos && other && !videos) return msg('sidebar.drop.photosAndFiles', { n: photos, m: other })
  return msg('sidebar.drop.files', { n: files.length })
}
