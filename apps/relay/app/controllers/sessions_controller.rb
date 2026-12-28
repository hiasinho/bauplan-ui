class SessionsController < ApplicationController
  skip_before_action :require_staffer

  def new
    @staffers = Staffer.order(:id)
  end

  def create
    staffer = Staffer.find_by!(slug: params.require(:staffer))
    reset_session
    session[:staffer_id] = staffer.id
    redirect_to root_path, status: :see_other
  end
end
