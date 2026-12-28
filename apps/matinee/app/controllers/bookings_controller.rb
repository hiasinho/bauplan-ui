class BookingsController < ApplicationController
  before_action :load_booking, except: %i[index create]
  before_action :draft_only, only: %i[edit update reserve]
  before_action :reserved_only, only: %i[cancel destroy]
  rescue_from ActiveRecord::StaleObjectError, with: :stale

  def index
    @bookings = mine.reserved.includes(:screening).order(reserved_at: :desc)
  end

  def create
    @screening = Screening.find(params[:screening_id])
    @booking = mine.new(screening: @screening)
    review
  end

  def update
    @booking.lock_version = params.expect(booking: [:lock_version]).expect(:lock_version)
    review
  end

  def edit
    check_availability
  end

  def show
  end

  def reserve
    @booking.lock_version = params.expect(:lock_version)
    @booking.reserve!
    redirect_to @booking, status: :see_other
  rescue Booking::ScreeningClosed
    conflict
  rescue ActiveRecord::StatementTimeout
    busy(:show)
  rescue ActiveRecord::RecordNotUnique
    @booking.reload
    @screening.admissions.reset
    check_availability
    conflict
  end

  def cancel
  end

  def destroy
    @booking.cancel!
    redirect_to bookings_path, notice: "Booking canceled. Your seats are available again.", status: :see_other
  rescue Booking::ScreeningClosed
    render :show, status: :conflict
  rescue ActiveRecord::StatementTimeout
    busy(:cancel)
  end

  private

  def busy(template)
    flash.now[:alert] = "The box office is busy. Please try again."
    response.set_header("Retry-After", "1")
    render template, status: :service_unavailable
  end

  def load_booking
    @booking = mine.find(params[:id])
    @screening = @booking.screening
  end

  def draft_only
    redirect_to @booking, status: :see_other if @booking.reserved_at?
  end

  def reserved_only
    raise ActiveRecord::RecordNotFound unless @booking.reserved_at?
  end

  def review
    details = params.permit(booking: [:name, :email, seats: []])[:booking] || {}
    @booking.assign_attributes(name: details[:name], email: details[:email], seats: details[:seats] || [])
    @booking.valid?
    return conflict if check_availability || @screening.closed?

    if @booking.errors.empty? && @booking.save
      redirect_to @booking, status: :see_other
    else
      render :edit, status: :unprocessable_content
    end
  end

  def check_availability
    lost = @booking.seats & @screening.occupied
    return false if lost.empty?

    @booking.seats -= lost
    @booking.errors.add(:base, "Just taken: #{lost.join(', ')}. Check the map and choose again.")
    true
  end

  def conflict
    if @booking.persisted? && (@screening.full? || @screening.closed?)
      @alternative = Screening.upcoming.where(film: @screening.film)
                              .where("starts_at > ?", @screening.starts_at)
                              .includes(:admissions).detect { |show| !show.full? }
    end
    render :edit, status: :conflict
  end

  def stale
    @booking.reload
    redirect_to @booking, status: :see_other, alert: "This booking changed in another tab. Check the latest details."
  end
end
