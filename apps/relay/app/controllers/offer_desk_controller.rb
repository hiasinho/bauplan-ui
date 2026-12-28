class OfferDeskController < ApplicationController
  before_action :load_owned_shift, only: [:new, :create]

  def index
    @open_offers = Offer.open.joins(:shift).where("shifts.starts_at > ?", StationClock.now)
      .order("shifts.starts_at", :id).includes(:shift, :offered_by)
    @history = Offer.where.not(status: "open").where("offered_by_id = :id OR claimed_by_id = :id", id: current_staffer.id)
      .order(closed_at: :desc, id: :desc).includes(:shift, :offered_by, :claimed_by)
  end

  def show
    @offer = Offer.where("status = 'open' OR offered_by_id = :id OR claimed_by_id = :id", id: current_staffer.id).find(params[:id])
    @conflict = @offer.shift.conflict_for(current_staffer) if @offer.open? && @offer.offered_by_id != current_staffer.id
  end

  def new
    if !@shift.upcoming? || @shift.open_offer
      @problem = "This shift can’t be offered. It has already started or is already on the cover desk."
      return render "relay/unavailable", status: :conflict
    end
    @offer = @shift.offers.build
  end

  def create
    @offer = @shift.offers.build(params.expect(offer: [:note]))
    exchange.post(@offer)
    redirect_to offer_path(@offer), status: :see_other, notice: "Cover requested. You’re still on this shift until someone takes it."
  rescue ActiveRecord::RecordInvalid
    render :new, formats: [:html], status: 422
  rescue CoverExchange::Rejected => error
    @offer.errors.add(:base, error.message)
    render :new, formats: [:html], status: error.status
  end

  def claim
    offer = exchange.claim(params[:id])
    redirect_to offer_path(offer), status: :see_other, notice: "Shift claimed. It’s on your rota now."
  rescue CoverExchange::Rejected => error
    unavailable(error)
  end

  def withdraw
    offer = exchange.withdraw(params[:id])
    redirect_to offer_path(offer), status: :see_other, notice: "Offer withdrawn. The shift is still yours."
  rescue CoverExchange::Rejected => error
    unavailable(error)
  end

  private

  def load_owned_shift
    @shift = current_staffer.shifts.find(params[:shift_id])
  end

  def exchange
    CoverExchange.new(current_staffer)
  end

  def unavailable(error)
    @problem = error.message
    render "relay/unavailable", formats: [:html], status: error.status
  end
end
