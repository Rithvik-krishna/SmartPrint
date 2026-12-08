import {
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TrackRateLimitGuard } from '../orders/track-rate-limit.guard';
import { DocumentsService } from './documents.service';

@Controller('documents')
export class DocumentsController {
  constructor(private readonly documentsService: DocumentsService) {}

  @UseGuards(TrackRateLimitGuard)
  @Post('upload/:shopId')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 500 * 1024 * 1024 }, // 500 MB limit
    }),
  )
  uploadDocument(
    @Param('shopId') shopId: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.documentsService.uploadDocument(shopId, file);
  }

  @UseGuards(JwtAuthGuard)
  @Get(':id/signed-url')
  getSignedUrl(
    @Param('id') id: string,
    @Req() req: { user: { userId: string } },
  ) {
    return this.documentsService.createSignedDownloadUrl(id, req.user.userId);
  }

  @Get(':id/file')
  async downloadSignedFile(
    @Param('id') id: string,
    @Query('shopId') shopId: string,
    @Query('expires') expires: string,
    @Query('sig') sig: string,
    @Res() res: Response,
  ) {
    const file = await this.documentsService.getDocumentFileBySignature(
      id,
      shopId,
      expires,
      sig,
    );
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${encodeURIComponent(file.originalFilename)}"`,
    );
    return file.stream.pipe(res);
  }

  @UseGuards(JwtAuthGuard)
  @Get(':id/preview')
  async previewDocument(
    @Param('id') id: string,
    @Req() req: { user: { userId: string } },
    @Res() res: Response,
  ) {
    const file = await this.documentsService.getDocumentFileForStaff(
      id,
      req.user.userId,
    );
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${encodeURIComponent(file.originalFilename)}"`,
    );
    return file.stream.pipe(res);
  }
}
