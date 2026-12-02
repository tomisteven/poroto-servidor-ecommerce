const asyncHandler = require('../utils/asyncHandler');
const { logAudit } = require('../services/audit.service');
const mediaService = require('../services/media.service');

const list = asyncHandler(async (req, res) => {
  const data = await mediaService.listMedia(req.query);
  res.json({ success: true, data });
});

const get = asyncHandler(async (req, res) => {
  const media = await mediaService.getMedia(req.params.id);
  res.json({ success: true, data: { media } });
});

const status = asyncHandler(async (req, res) => {
  res.json({ success: true, data: mediaService.getMediaStatus() });
});

const signature = asyncHandler(async (req, res) => {
  const data = mediaService.createUploadSignature({
    folder: req.body.folder,
    resourceType: req.body.resourceType,
  });
  res.json({ success: true, data });
});

const upload = asyncHandler(async (req, res) => {
  const media = await mediaService.uploadMedia({
    file: req.file,
    folder: req.body.folder,
    alt: req.body.alt,
    tags: req.body.tags,
    user: req.user,
  });

  await logAudit({
    req,
    action: 'media.upload',
    moduleName: 'media',
    entity: 'MediaAsset',
    entityId: media.id,
    changes: { publicId: media.publicId, folder: media.folder },
  });

  res.status(201).json({ success: true, data: { media } });
});

const update = asyncHandler(async (req, res) => {
  const media = await mediaService.updateMedia(req.params.id, req.body);

  await logAudit({
    req,
    action: 'media.update',
    moduleName: 'media',
    entity: 'MediaAsset',
    entityId: media.id,
    changes: { alt: media.alt, folder: media.folder, tags: media.tags },
  });

  res.json({ success: true, data: { media } });
});

const remove = asyncHandler(async (req, res) => {
  const result = await mediaService.deleteMedia(req.params.id);

  await logAudit({
    req,
    action: 'media.delete',
    moduleName: 'media',
    entity: 'MediaAsset',
    entityId: result.id,
    changes: { publicId: result.publicId },
  });

  res.json({ success: true, data: result });
});

module.exports = { list, get, status, signature, upload, update, remove };
