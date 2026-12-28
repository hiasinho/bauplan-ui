class ApplicationController < ActionController::Base
  before_action :require_user
  helper_method :current_user, :awaiting_count

  rescue_from Estimate::Forbidden do
    render "sessions/forbidden", status: :forbidden, formats: :html
  end

  private

  def current_user = @current_user ||= User.find_by(id: session[:user_id])
  def awaiting_count = @awaiting_count ||= Estimate.where(status: "sent").count
  def require_user = current_user || redirect_to(new_session_path, status: :see_other)
end
