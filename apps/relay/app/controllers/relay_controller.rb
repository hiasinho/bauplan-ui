class RelayController < ApplicationController
  def week
    @week = StationClock.today.beginning_of_week
    @mine = current_staffer.shifts.during(@week.beginning_of_day...(@week + 7).beginning_of_day)
      .chronological.includes(:open_offer, claimed_offer: :offered_by).to_a
    @next_shift = @mine.find(&:upcoming?)
    @live = Shift.where(broadcast: true).where("starts_at <= ? AND ends_at > ?", StationClock.now, StationClock.now)
      .chronological.includes(:staffer).first
  end

  def on_air
    date = params[:date]
    return head :bad_request if date && (!date.is_a?(String) || !date.match?(/\A\d{4}-\d{2}-\d{2}\z/))
    @day = date ? Date.iso8601(date) : StationClock.today
    return head :bad_request unless (Date.new(2000, 1, 2)..Date.new(2100, 12, 30)).cover?(@day)

    @broadcasts = Shift.where(broadcast: true).during(@day.beginning_of_day...(@day + 1).beginning_of_day)
      .chronological.includes(:staffer, :open_offer)
  rescue Date::Error
    head :bad_request
  end

  def show
    @shift = Shift.find(params[:id])
    if @shift.staffer_id != current_staffer.id && !@shift.broadcast?
      raise ActiveRecord::RecordNotFound
    end
    @mine = @shift.staffer_id == current_staffer.id
  end
end
