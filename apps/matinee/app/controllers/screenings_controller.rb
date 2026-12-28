class ScreeningsController < ApplicationController
  def index
    shows = Screening.upcoming.includes(:admissions).to_a
    @days = shows.map { |show| show.starts_at.to_date }.uniq
    @day = @days.find { |day| day.iso8601 == params[:day] } || @days.first
    @period = %w[early late].include?(params[:period]) ? params[:period] : "all"
    @program = shows.select do |show|
      next false unless show.starts_at.to_date == @day

      @period == "all" || @period == (show.starts_at.hour < 17 ? "early" : "late")
    end.group_by(&:film)
  end

  def show
    @screening = Screening.find(params[:id])
    @booking = @screening.bookings.new(seats: [])
    if params[:from]
      draft = mine.where(reserved_at: nil).find(params.expect(:from))
      raise ActiveRecord::RecordNotFound unless draft.screening.film == @screening.film

      @booking.assign_attributes(draft.slice(:name, :email))
    end
    render "bookings/edit"
  end
end
