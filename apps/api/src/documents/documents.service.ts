import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
  UnauthorizedException,
  OnModuleInit,
  OnModuleDestroy,
  Logger,
} from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { Readable } from 'stream';
import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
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
const CLEANUP_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes safety-net sweep

@Injectable()
export class DocumentsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DocumentsService.name);
  private readonly storageDir: string;
  private readonly signingSecret: string;
  private readonly r2Client: S3Client | null = null;
  private readonly r2Bucket: string | null = null;
  private cleanupTimer: NodeJS.Timeout | null = null;

  constructor(private readonly prisma: PrismaService) {
    const secret = process.env.DOCUMENT_SIGNING_SECRET;
    if (!secret || secret.length < 32) {
      throw new Error(
        'DOCUMENT_SIGNING_SECRET env variable is required and must be at least 32 characters long.',
      );
    }
    this.signingSecret = secret;
    this.storageDir = path.resolve(process.env.STORAGE_DIR || './uploads');

    const accountId = process.env.R2_ACCOUNT_ID?.trim();
    const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
    const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
    const bucketName = process.env.R2_BUCKET_NAME?.trim();

    if (accountId && accessKeyId && secretAccessKey && bucketName) {
      this.r2Bucket = bucketName;
      this.r2Client = new S3Client({
        region: 'auto',
        endpoint:
          process.env.R2_ENDPOINT?.trim() ||
          `https://${accountId}.r2.cloudflarestorage.com`,
        credentials: {
          accessKeyId,
          secretAccessKey,
        },
      });
      this.logger.log(`Cloudflare R2 storage enabled (bucket: ${bucketName})`);
    } else {
      if (!fs.existsSync(this.storageDir)) {
        fs.mkdirSync(this.storageDir, { recursive: true });
      }
      this.logger.log(`Local disk storage enabled (${this.storageDir})`);
    }
  }

  onModuleInit() {
    if (!this.signingSecret || this.signingSecret.length < 32) {
      throw new Error(
        'DOCUMENT_SIGNING_SECRET env variable is required and must be at least 32 characters long.',
      );
    }

    void this.cleanupExpiredDocuments().catch((err) => {
      this.logger.warn(
        `Initial document cleanup failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
    this.cleanupTimer = setInterval(() => {
      void this.cleanupExpiredDocuments().catch((err) => {
        this.logger.warn(
          `Scheduled document cleanup failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
    }, CLEANUP_INTERVAL_MS);
    this.cleanupTimer.unref();
  }

  onModuleDestroy() {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
  }

  private async unlinkAndClearDocuments(
    docs: { id: string; storageKey: string; retentionExpiresAt: Date | null }[],
  ): Promise<number> {
    const now = new Date();
    let deletedCount = 0;

    for (const doc of docs) {
      if (!doc.storageKey) continue;

      if (this.r2Client && this.r2Bucket) {
        try {
          await this.r2Client.send(
            new DeleteObjectCommand({
              Bucket: this.r2Bucket,
              Key: doc.storageKey,
            }),
          );
        } catch (err) {
          this.logger.warn(
            `Failed to delete R2 object ${doc.storageKey}: ${err instanceof Error ? err.message : String(err)}`,
          );
          continue;
        }
      } else {
        const fullPath = path.join(this.storageDir, doc.storageKey);
        try {
          await fs.promises.unlink(fullPath);
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
            this.logger.warn(
              `Failed to delete file ${fullPath}: ${err instanceof Error ? err.message : String(err)}`,
            );
            continue;
          }
        }
      }

      await this.prisma.document.update({
        where: { id: doc.id },
        data: {
          storageKey: '',
          retentionExpiresAt: doc.retentionExpiresAt ?? now,
        },
      });
      deletedCount += 1;
    }

    return deletedCount;
  }

  async deleteDocumentsForOrder(orderId: string): Promise<number> {
    const docs = await this.prisma.document.findMany({
      where: {
        orderId,
        storageKey: { not: '' },
      },
      select: { id: true, storageKey: true, retentionExpiresAt: true },
    });

    const deletedCount = await this.unlinkAndClearDocuments(docs);
    if (deletedCount > 0) {
      this.logger.log(`Deleted ${deletedCount} document file(s) immediately for order ${orderId}`);
    }
    return deletedCount;
  }

  async cleanupExpiredDocuments(): Promise<number> {
    const now = new Date();

    const expiredDocs = await this.prisma.document.findMany({
      where: {
        storageKey: { not: '' },
        OR: [
          { retentionExpiresAt: { lte: now } },
          {
            order: {
              orderStatus: { in: ['COMPLETED', 'COLLECTED', 'CANCELLED'] },
            },
          },
        ],
      },
      select: { id: true, storageKey: true, retentionExpiresAt: true },
      take: 200,
    });

    const deletedCount = await this.unlinkAndClearDocuments(expiredDocs);
    if (deletedCount > 0) {
      this.logger.log(`Cleaned up ${deletedCount} expired document file(s) from storage`);
    }

    return deletedCount;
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

    const safeOriginalName =
      Array.from(path.basename(file.originalname || 'document'))
        .map((ch) => {
          const code = ch.charCodeAt(0);
          return code < 32 || code === 127 || '<>:"/\\|?*'.includes(ch) ? '_' : ch;
        })
        .join('')
        .slice(0, 180) || 'document';
    const safeExt = path.extname(safeOriginalName).toLowerCase() || '.bin';
    const storageKey = `${shopId}/${randomUUID()}${safeExt}`;

    if (this.r2Client && this.r2Bucket) {
      await this.r2Client.send(
        new PutObjectCommand({
          Bucket: this.r2Bucket,
          Key: storageKey,
          Body: file.buffer,
          ContentType: file.mimetype,
        }),
      );
    } else {
      const shopDir = path.join(this.storageDir, shopId);
      if (!fs.existsSync(shopDir)) {
        fs.mkdirSync(shopDir, { recursive: true });
      }
      const fullPath = path.join(this.storageDir, storageKey);
      await fs.promises.writeFile(fullPath, file.buffer);
    }

    const doc = await this.prisma.document.create({
      data: {
        shopId,
        originalFilename: safeOriginalName,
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

  private async openStorageStream(storageKey: string): Promise<Readable> {
    if (!storageKey) {
      throw new NotFoundException('Document file has expired and been removed from storage');
    }

    if (this.r2Client && this.r2Bucket) {
      try {
        const res = await this.r2Client.send(
          new GetObjectCommand({
            Bucket: this.r2Bucket,
            Key: storageKey,
          }),
        );
        if (!res.Body) {
          throw new NotFoundException('Document file missing from R2 storage');
        }
        return res.Body as Readable;
      } catch (err) {
        if (err instanceof NotFoundException) throw err;
        throw new NotFoundException('Document file missing from R2 storage');
      }
    }

    const fullPath = path.join(this.storageDir, storageKey);
    if (!fs.existsSync(fullPath)) {
      throw new NotFoundException('Document file missing from storage');
    }
    return fs.createReadStream(fullPath);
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

    const stream = await this.openStorageStream(doc.storageKey);

    return {
      stream,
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

    const stream = await this.openStorageStream(doc.storageKey);

    return {
      stream,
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
