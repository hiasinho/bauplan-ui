class ApplicationController < ActionController::Base
  protect_from_forgery with: :exception
  helper_method :current_staffer
  before_action :require_staffer
  after_action :no_cache

  rescue_from ActiveRecord::RecordNotFound, with: :not_found

  private

  def current_staffer
    return @current_staffer if defined?(@current_staffer)
    @current_staffer = Staffer.find_by(id: session[:staffer_id]) if session[:staffer_id]
  end

  def require_staffer
    redirect_to new_session_path, status: :see_other unless current_staffer
  end

  def no_cache
    response.headers["Cache-Control"] = "no-store"
  end

  def not_found
    @problem = "That shift or handover isn’t available to this profile."
    render "relay/unavailable", formats: [:html], status: :not_found
  end
end
