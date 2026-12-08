import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
  UnauthorizedException,
  OnModuleInit,
} from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { PDFDocument } from 'pdf-lib';
import { PrismaService } from '../prisma/prisma.service';
import { assertShopSubscriptionActive } from '../billing/subscription.helper';

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
]);

const MAX_SIGNED_URL_TTL_SECONDS = 300; // 5 minutes max
const DEFAULT_SIGNED_URL_TTL_SECONDS = 240; // 4 minutes

@Injectable()
export class DocumentsService implements OnModuleInit {
  private readonly storageDir: string;
  private readonly signingSecret: string;

  constructor(private readonly prisma: PrismaService) {
    const secret = process.env.DOCUMENT_SIGNING_SECRET;
    if (!secret || secret.length < 32) {
      throw new Error(
        'DOCUMENT_SIGNING_SECRET env variable is required and must be at least 32 characters long.',
      );
    }
    this.signingSecret = secret;
    this.storageDir = path.resolve(process.env.STORAGE_DIR || './uploads');
    if (!fs.existsSync(this.storageDir)) {
      fs.mkdirSync(this.storageDir, { recursive: true });
    }
  }

  onModuleInit() {
    if (!this.signingSecret || this.signingSecret.length < 32) {
      throw new Error(
        'DOCUMENT_SIGNING_SECRET env variable is required and must be at least 32 characters long.',
      );
    }
  }

  private getSigningSecret(): string {
    return this.signingSecret;
  }

  private signPayload(documentId: string, shopId: string, expires: number): string {
    const payload = `${documentId}:${shopId}:${expires}`;
    return createHmac('sha256', this.getSigningSecret())
      .update(payload)
      .digest('hex');
  }

  async uploadDocument(shopId: string, file: Express.Multer.File) {
    if (!file) {
      throw new BadRequestException('No file provided');
    }

    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      throw new BadRequestException(
        'Unsupported file type. Allowed formats: PDF, JPG, JPEG, PNG.',
      );
    }

    const shop = await this.prisma.shop.findUnique({ where: { id: shopId } });
    if (!shop || shop.status !== 'ACTIVE') {
      throw new NotFoundException('Shop not found or inactive');
    }
    assertShopSubscriptionActive(shop);

    let pageCount = 1;
    if (file.mimetype === 'application/pdf') {
      try {
        const pdfDoc = await PDFDocument.load(file.buffer);
        pageCount = pdfDoc.getPageCount();
        if (pageCount <= 0) {
          throw new Error('Empty PDF');
        }
      } catch {
        throw new BadRequestException(
          'Unable to read PDF. File may be corrupted or password-protected.',
        );
      }
    }

    const shopDir = path.join(this.storageDir, shopId);
    if (!fs.existsSync(shopDir)) {
      fs.mkdirSync(shopDir, { recursive: true });
    }

    const safeExt = path.extname(file.originalname).toLowerCase() || '.bin';
    const storageKey = `${shopId}/${randomUUID()}${safeExt}`;
    const fullPath = path.join(this.storageDir, storageKey);

    await fs.promises.writeFile(fullPath, file.buffer);

    const doc = await this.prisma.document.create({
      data: {
        shopId,
        originalFilename: file.originalname,
        storageKey,
        mimeType: file.mimetype,
        pageCount,
        fileSize: file.size,
      },
    });

    return {
      id: doc.id,
      originalFilename: doc.originalFilename,
      mimeType: doc.mimeType,
      pageCount: doc.pageCount,
      fileSize: doc.fileSize,
    };
  }

  async createSignedDownloadUrl(documentId: string, userId: string) {
    const doc = await this.prisma.document.findUnique({
      where: { id: documentId },
    });
    if (!doc) {
      throw new NotFoundException('Document not found');
    }

    await this.assertShopOwnership(doc.shopId, userId);

    const expires =
      Math.floor(Date.now() / 1000) + DEFAULT_SIGNED_URL_TTL_SECONDS;
    const sig = this.signPayload(doc.id, doc.shopId, expires);
    const url = `/documents/${doc.id}/file?shopId=${encodeURIComponent(doc.shopId)}&expires=${expires}&sig=${sig}`;

    return {
      url,
      expiresAt: new Date(expires * 1000).toISOString(),
      expiresInSeconds: DEFAULT_SIGNED_URL_TTL_SECONDS,
    };
  }

  async getDocumentFileBySignature(
    documentId: string,
    shopId: string,
    expiresStr: string,
    sig: string,
  ) {
    if (!shopId || !expiresStr || !sig) {
      throw new UnauthorizedException('Missing signature parameters');
    }

    const expires = Number(expiresStr);
    const now = Math.floor(Date.now() / 1000);
    if (
      !Number.isFinite(expires) ||
      expires <= now ||
      expires - now > MAX_SIGNED_URL_TTL_SECONDS
    ) {
      throw new UnauthorizedException('Signed URL has expired or is invalid');
    }

    const expectedSig = this.signPayload(documentId, shopId, expires);
    const sigBuf = Buffer.from(sig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');

    if (
      sigBuf.length !== expectedBuf.length ||
      !timingSafeEqual(sigBuf, expectedBuf)
    ) {
      throw new UnauthorizedException('Invalid document signature');
    }

    const doc = await this.prisma.document.findUnique({
      where: { id: documentId },
    });
    if (!doc || doc.shopId !== shopId) {
      throw new ForbiddenException('Document does not belong to shop');
    }

    const fullPath = path.join(this.storageDir, doc.storageKey);
    if (!fs.existsSync(fullPath)) {
      throw new NotFoundException('Document file missing from storage');
    }

    return {
      fullPath,
      mimeType: doc.mimeType,
      originalFilename: doc.originalFilename,
    };
  }

  async getDocumentFileForStaff(documentId: string, userId: string) {
    const doc = await this.prisma.document.findUnique({
      where: { id: documentId },
    });
    if (!doc) {
      throw new NotFoundException('Document not found');
    }

    await this.assertShopOwnership(doc.shopId, userId);

    const fullPath = path.join(this.storageDir, doc.storageKey);
    if (!fs.existsSync(fullPath)) {
      throw new NotFoundException('Document file missing from storage');
    }

    return {
      fullPath,
      mimeType: doc.mimeType,
      originalFilename: doc.originalFilename,
    };
  }

  private async assertShopOwnership(shopId: string, userId: string) {
    const shop = await this.prisma.shop.findUnique({
      where: { id: shopId },
      include: { staff: { where: { userId } } },
    });

    if (!shop || (shop.ownerId !== userId && shop.staff.length === 0)) {
      throw new ForbiddenException('Not authorized to access this document');
    }
  }
}
