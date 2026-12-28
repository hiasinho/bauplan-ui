class ApplicationController < ActionController::Base
  before_action :no_store
  rescue_from ActiveRecord::RecordNotFound do
    render "application/missing", status: :not_found
  end

  private

  def visitor
    session[:visitor] ||= SecureRandom.hex(24)
  end

  def mine = Booking.where(owner: visitor)

  def no_store
    response.headers["Cache-Control"] = "no-store"
    visitor
  end
end
