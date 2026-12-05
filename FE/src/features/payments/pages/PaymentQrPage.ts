import type { RouteContext } from '@/app/router';
import { isAppError, toUserErrorMessage } from '@/api/errors';
import { paymentsService } from '@/features/payments/payments.service';
import { renderErrorPage } from '@/features/system/pages/ErrorPage';
import { renderMemberShell } from '@/layouts/member/MemberShell';
import { renderErrorBanner, renderLoadingSkeleton } from '@/shared/components/EmptyErrorState';
import { renderBookingStatusBadge, renderPaymentStatusBadge } from '@/shared/components/StatusBadge';
import { showToast } from '@/shared/components/Toast';
import { escapeHtml } from '@/shared/utils/dom';
import { formatCountdownMmSs, formatDateVi, formatVnd, secondsRemaining } from '@/shared/utils/format';

export async function renderPaymentQrPage(ctx: RouteContext): Promise<void> {
  const bookingId = ctx.params.bookingId ?? '';

  const main = renderMemberShell({
    container: ctx.container,
    activeNav: 'bookings',
    contentHtml: `<div id="b04Root">${renderLoadingSkeleton(2)}</div>`,
  });

  const root = main.querySelector<HTMLElement>('#b04Root')!;
  let activeTimer: number | null = null;
  const clearTimer = () => {
    if (activeTimer !== null) {
      window.clearInterval(activeTimer);
      activeTimer = null;
    }
  };
  ctx.onCleanup(clearTimer);

  const load = async () => {
    clearTimer();
    root.innerHTML = renderLoadingSkeleton(2);
    try {
      const { booking: bk, payment } = await paymentsService.checkPaymentStatus(bookingId);
      if (payment.status === 'NOT_REQUIRED') {
        ctx.navigate(`/don-dich-vu/${encodeURIComponent(bk.id)}`, { replace: true });
        return;
      }

      // Nếu đơn đã PAID hoặc NEEDS_REVIEW, cho phép xem kết quả ngay hoặc chuyển tới B05
      const isPending = bk.status === 'PENDING_PAYMENT' && payment.status === 'PENDING';
      const remainingSec = secondsRemaining(payment.expiresAt);

      root.innerHTML = `
        <div class="flex flex-col gap-space-6">
          <div class="flex flex-col gap-space-2">
            <a href="/don-dich-vu/${encodeURIComponent(bk.id)}" class="tl-back-btn self-start">
              <span class="tl-back-icon" aria-hidden="true">
                <span class="material-symbols-outlined text-[16px]">arrow_back</span>
              </span>
              <span>Quay lại chi tiết đơn ${escapeHtml(bk.id)}</span>
            </a>
            <div class="flex flex-wrap items-center justify-between gap-space-3">
              <div class="flex flex-wrap items-center gap-space-3">
                <h1 class="font-headline text-headline-lg text-on-surface">Trạng thái thanh toán</h1>
                ${renderBookingStatusBadge(bk.status)}
                ${renderPaymentStatusBadge(payment.status)}
              </div>
              ${
                isPending
                  ? `<span id="b04CountdownPill" class="inline-flex items-center gap-space-2 px-space-4 py-space-2 rounded-full bg-warning-bg text-on-warning-bg font-label text-label-md tabular-nums">
                       <span class="material-symbols-outlined text-[18px]">timer</span>
                       <span>Thời gian giữ chỗ còn <strong id="b04TimerVal">${formatCountdownMmSs(remainingSec)}</strong></span>
                     </span>`
                  : ''
              }
            </div>
          </div>

          ${
            !isPending
              ? `
                <section class="bg-surface border border-border rounded-xl p-space-6 shadow-sm flex flex-col gap-space-4">
                  <div class="p-space-4 rounded-lg ${
                    bk.status === 'CONFIRMED'
                      ? 'bg-success-bg text-on-success-bg'
                      : bk.paymentStatus === 'NEEDS_REVIEW'
                        ? 'bg-error-bg text-on-error-bg'
                        : 'bg-warning-bg text-on-warning-bg'
                  } font-body text-body-md">
                    ${
                      bk.status === 'CONFIRMED'
                        ? 'Đơn dịch vụ đã được xác nhận thanh toán thành công.'
                        : bk.paymentStatus === 'NEEDS_REVIEW'
                          ? 'Hệ thống ghi nhận giao dịch cần đối soát (chuyển tiền muộn, thiếu hoặc thừa tiền).'
                          : bk.status === 'EXPIRED'
                            ? 'Đơn đã hết hạn giữ chỗ. Bạn có thể kiểm tra số chỗ và đặt lại nếu còn nhu cầu.'
                            : 'Đơn đã hủy và không còn tiếp nhận thanh toán.'
                    }
                  </div>
                  <div class="flex flex-wrap gap-space-3">
                    <a href="/thanh-toan/${encodeURIComponent(bk.id)}/ket-qua" class="inline-flex items-center justify-center min-h-[44px] px-space-6 rounded bg-primary text-on-primary hover:bg-primary-hover font-label text-label-md">Xem trang kết quả thanh toán</a>
                    ${
                      bk.status === 'EXPIRED' || bk.status === 'CANCELLED'
                        ? `<a href="/dat-dich-vu/${encodeURIComponent(bk.serviceId)}" class="inline-flex items-center justify-center min-h-[44px] px-space-6 rounded border border-primary text-primary hover:bg-primary-light font-label text-label-md">Đặt lại đơn mới</a>`
                        : ''
                    }
                  </div>
                </section>
              `
              : `
                <div class="grid grid-cols-1 lg:grid-cols-12 gap-space-6 items-start">
                  <section class="lg:col-span-12 bg-surface border border-border rounded-xl p-space-6 shadow-sm flex flex-col gap-space-4">
                    <h2 class="font-headline text-headline-md">Chưa cấu hình nhận chuyển khoản</h2>
                    <p>Vui lòng chưa chuyển tiền cho đơn này.</p>
                    <p>${escapeHtml(bk.serviceName)} · ${formatDateVi(bk.serviceDate)} · ${bk.guestCount} khách</p>
                    <strong>${formatVnd(payment.expectedAmountVnd)}</strong>
                      <div class="flex flex-wrap items-center gap-space-3 pt-space-2">
                        <button type="button" id="checkPaymentBtn" class="flex-1 min-h-[44px] px-space-6 rounded bg-primary text-on-primary hover:bg-primary-hover font-label text-label-lg inline-flex items-center justify-center gap-space-2 transition-colors">
                          <span class="material-symbols-outlined text-[20px]">sync</span>
                          <span>Kiểm tra thanh toán</span>
                        </button>
                        <a href="/don-dich-vu/${encodeURIComponent(bk.id)}" class="min-h-[44px] px-space-4 rounded border border-border bg-surface text-on-surface hover:bg-surface-muted font-label text-label-md inline-flex items-center justify-center">Xem đơn</a>
                      </div>
                    </section>

                </div>
              `
          }
        </div>
      `;

      const checkBtn = root.querySelector<HTMLButtonElement>('#checkPaymentBtn');
      checkBtn?.addEventListener('click', async () => {
        if (checkBtn.disabled) return;
        checkBtn.disabled = true;
        checkBtn.textContent = 'Đang tra cứu máy chủ...';
        try {
          const latest = await paymentsService.checkPaymentStatus(bk.id);
          if (latest.booking.status === 'PENDING_PAYMENT' && latest.payment.status === 'PENDING') {
            showToast('Đơn vẫn đang giữ chỗ. Chưa ghi nhận thanh toán.', 'info');
            checkBtn.disabled = false;
            checkBtn.innerHTML = `<span class="material-symbols-outlined text-[20px]">sync</span><span>Kiểm tra thanh toán</span>`;
          } else {
            ctx.navigate(`/thanh-toan/${encodeURIComponent(bk.id)}/ket-qua`);
          }
        } catch (err) {
          showToast(toUserErrorMessage(err), 'error');
          checkBtn.disabled = false;
          checkBtn.innerHTML = `<span class="material-symbols-outlined text-[20px]">sync</span><span>Kiểm tra thanh toán</span>`;
        }
      });

      if (isPending) {
        activeTimer = window.setInterval(() => {
          const sec = secondsRemaining(payment.expiresAt);
          const timerVal = root.querySelector<HTMLElement>('#b04TimerVal');
          if (timerVal) timerVal.textContent = formatCountdownMmSs(sec);
          if (sec <= 0) {
            // Đồng hồ về 00:00 không có nghĩa đã thanh toán! Truy vấn lại máy chủ để xác minh EXPIRED hay PAID
            clearTimer();
            void load();
          }
        }, 1000);
      }
    } catch (err) {
      if (isAppError(err) && (err.code === 'NOT_FOUND' || err.code === 'FORBIDDEN')) {
        renderErrorPage(ctx, { code: err.code === 'FORBIDDEN' ? '403' : '404', description: err.message });
        return;
      }
      root.innerHTML = renderErrorBanner(toUserErrorMessage(err), 'retryB04');
      root.querySelector('#retryB04')?.addEventListener('click', () => void load());
    }
  };

  await load();
}
