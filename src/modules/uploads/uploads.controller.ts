import { BadRequestException, Controller, Post, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { S3Client } from '@aws-sdk/client-s3';
import multerS3 from 'multer-s3';
import { diskStorage } from 'multer';
import { extname, join } from 'path';
import { mkdirSync } from 'fs';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';

const ALLOWED = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];

const R2_ENDPOINT = process.env.R2_ENDPOINT;
const R2_ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID;
const R2_SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY;
const R2_BUCKET_NAME = process.env.R2_BUCKET_NAME;
const R2_PUBLIC_URL = process.env.R2_PUBLIC_URL;

const USE_R2 = Boolean(
  R2_ENDPOINT && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY && R2_BUCKET_NAME,
);

const UPLOAD_DIR = join(process.cwd(), 'uploads');

// ສ້າງ S3 Client ເຊື່ອມຕໍ່ກັບ Cloudflare R2 ໂດຍໃຊ້ Endpoint ຈາກ Account Details
const s3 = USE_R2
  ? new S3Client({
      region: 'auto',
      endpoint: R2_ENDPOINT,
      forcePathStyle: true,
      credentials: {
        accessKeyId: R2_ACCESS_KEY_ID!,
        secretAccessKey: R2_SECRET_ACCESS_KEY!,
      },
    })
  : null;

const key = (_req: any, file: Express.Multer.File, cb: any) => {
  const unique = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
  cb(null, `${unique}${extname(file.originalname).toLowerCase()}`);
};

// ໃຊ້ Cloudflare R2 ຖ້າຕັ້ງຄ່າຄົບ, ຖ້າບໍ່ຄົ່ນຈະເກັບໄຟລ໌ໄວ້ໃນເຄື່ອງ (uploads/)
const storage = USE_R2
  ? multerS3({
      s3: s3 as any,
      bucket: R2_BUCKET_NAME!,
      contentType: multerS3.AUTO_CONTENT_TYPE,
      key,
    })
  : diskStorage({
      destination: (_req, _file, cb) => {
        mkdirSync(UPLOAD_DIR, { recursive: true });
        cb(null, UPLOAD_DIR);
      },
      filename: key,
    });

@ApiTags('Admin / Uploads')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'STAFF')
@Controller('admin/uploads')
export class UploadsController {
  @Post()
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FilesInterceptor('files', 10, {
      storage,
      limits: { fileSize: 5 * 1024 * 1024 },
      fileFilter: (_req, file, cb) => {
        if (!ALLOWED.includes(extname(file.originalname).toLowerCase())) {
          return cb(new BadRequestException('ຮອງຮັບສະເພາະຮູບພາບ jpg, jpeg, png, webp, gif'), false);
        }
        cb(null, true);
      },
    }),
  )
  upload(@UploadedFiles() files: Express.Multer.File[]) {
    return {
      files: (files ?? []).map((f: any) => {
        if (USE_R2) {
          return {
            url: f.location || `${R2_PUBLIC_URL}/${f.key}`,
            filename: f.key,
            size: f.size,
          };
        }
        return {
          url: `/uploads/${f.filename}`,
          filename: f.filename,
          size: f.size,
        };
      }),
    };
  }
}
